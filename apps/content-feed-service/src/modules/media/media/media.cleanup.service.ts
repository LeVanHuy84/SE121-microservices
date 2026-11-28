import { InjectRedis } from "@nestjs-modules/ioredis";
import { Injectable, Logger } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { InjectRepository } from "@nestjs/typeorm";
import { MediaResourceType, MediaVisibility } from "@repo/dtos";
import { randomUUID } from "crypto";
import Redis from "ioredis";
import { In, IsNull, LessThan, Repository } from "typeorm";
import { CloudinaryService } from "../cloudinary/cloudinary.service";
import { Media, MediaStatus } from "../entities/media.entity";

@Injectable()
export class MediaCleanupService {
  private readonly logger = new Logger(MediaCleanupService.name);
  private readonly lockKey = "media:cleanup:lock";
  private readonly lockTtlSeconds = 300;
  private readonly pageSize = 500;

  constructor(
    @InjectRepository(Media)
    private readonly mediaRepo: Repository<Media>,
    private readonly cloudinary: CloudinaryService,
    @InjectRedis() private readonly redis: Redis,
  ) {}

  private async releaseLock(lockToken: string) {
    const releaseScript = `
      if redis.call("get", KEYS[1]) == ARGV[1] then
        return redis.call("del", KEYS[1])
      end
      return 0
    `;
    try {
      await this.redis.eval(releaseScript, 1, this.lockKey, lockToken);
    } catch (error) {
      this.logger.warn(
        `Failed to release cleanup lock: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  @Cron(process.env.MEDIA_CLEANUP_CRON || "0 */10 * * * *")
  async cleanupOrphanedMedia() {
    const lockToken = randomUUID();
    const acquired = await this.redis.set(
      this.lockKey,
      lockToken,
      "EX",
      this.lockTtlSeconds,
      "NX",
    );

    if (!acquired) {
      return;
    }

    try {
      const ttlMinutes = parseInt(
        process.env.MEDIA_ORPHAN_TTL_MINUTES || "30",
        10,
      );
      const now = new Date();
      const legacyCutoff = new Date(now.getTime() - ttlMinutes * 60 * 1000);
      const targetStatuses = [MediaStatus.PENDING, MediaStatus.UPLOADED];

      const orphans = await this.mediaRepo.find({
        where: [
          {
            status: In(targetStatuses),
            expiresAt: LessThan(now),
          },
          {
            status: In(targetStatuses),
            expiresAt: IsNull(),
            createdAt: LessThan(legacyCutoff),
          },
        ],
        order: { createdAt: "ASC" },
        take: this.pageSize,
      });

      if (!orphans.length) {
        return;
      }

      this.logger.log(`Found ${orphans.length} expired orphaned media records`);

      const grouped = new Map<
        string,
        {
          resourceType: MediaResourceType;
          visibility: MediaVisibility;
          ids: string[];
          publicIds: string[];
        }
      >();

      for (const media of orphans) {
        const key = `${media.resourceType}:${media.visibility}`;
        const existing = grouped.get(key);
        if (existing) {
          existing.ids.push(media.id);
          existing.publicIds.push(media.publicId);
        } else {
          grouped.set(key, {
            resourceType: media.resourceType,
            visibility: media.visibility,
            ids: [media.id],
            publicIds: [media.publicId],
          });
        }
      }

      for (const group of grouped.values()) {
        try {
          await this.cloudinary.deleteResourcesBatch(
            group.publicIds,
            group.resourceType,
            group.visibility,
          );
          await this.mediaRepo.delete({ id: In(group.ids) });
          this.logger.log(
            `Cleaned ${group.publicIds.length} orphaned media items (${group.resourceType}/${group.visibility})`,
          );
        } catch (error) {
          this.logger.warn(
            `Failed to batch delete orphaned media (${group.resourceType}/${group.visibility}): ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    } finally {
      await this.releaseLock(lockToken);
    }
  }
}
