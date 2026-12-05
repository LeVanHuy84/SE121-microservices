import { Injectable, Logger } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { MediaResourceType, MediaVisibility } from "@repo/dtos";
import { EntityManager, In, Repository } from "typeorm";
import { CloudinaryService } from "../cloudinary/cloudinary.service";
import { Media, MediaStatus } from "../entities/media.entity";

@Injectable()
export class MediaConsumerService {
  private readonly logger = new Logger(MediaConsumerService.name);

  constructor(
    private readonly cloudinary: CloudinaryService,
    @InjectRepository(Media)
    private readonly mediaRepo: Repository<Media>,
  ) {}

  private getRepo(manager?: EntityManager): Repository<Media> {
    return manager ? manager.getRepository(Media) : this.mediaRepo;
  }

  async deleteMedia(
    items: { publicId: string; resourceType?: "image" | "video" | "raw" }[],
    ownerId: string,
    isAdminOverride = false,
    manager?: EntityManager,
  ) {
    if (!items.length) {
      return;
    }

    const repo = this.getRepo(manager);
    const publicIds = items.map((item) => item.publicId);
    const existing = await repo.find({
      where: { publicId: In(publicIds) },
    });
    const existingMap = new Map(
      existing.map((media) => [media.publicId, media]),
    );

    const grouped = new Map<
      string,
      {
        resourceType: MediaResourceType;
        visibility: MediaVisibility;
        ids: string[];
        publicIds: string[];
      }
    >();

    for (const item of items) {
      const found = existingMap.get(item.publicId);
      if (!found) {
        this.logger.warn(
          `Skipping delete for unknown media publicId=${item.publicId}`,
        );
        continue;
      }

      if (!isAdminOverride && found.ownerId !== ownerId) {
        this.logger.warn(
          `Blocked unauthorized media delete publicId=${item.publicId} by ownerId=${ownerId}`,
        );
        continue;
      }

      const key = `${found.resourceType}:${found.visibility}`;
      const group = grouped.get(key);
      if (group) {
        group.ids.push(found.id);
        group.publicIds.push(found.publicId);
      } else {
        grouped.set(key, {
          resourceType: found.resourceType,
          visibility: found.visibility,
          ids: [found.id],
          publicIds: [found.publicId],
        });
      }
    }

    for (const group of grouped.values()) {
      await this.cloudinary.deleteResourcesBatch(
        group.publicIds,
        group.resourceType,
        group.visibility,
      );
      await repo.delete({ id: In(group.ids) });
      this.logger.log(
        `Deleted ${group.publicIds.length} media items (resourceType=${group.resourceType}, visibility=${group.visibility})`,
      );
    }
  }

  async assignContentId(
    contentId: string,
    ownerId: string,
    items: {
      publicId: string;
      url?: string;
      type?: "image" | "video" | "audio" | "file";
    }[],
    manager?: EntityManager,
  ) {
    if (!items.length) return;

    const repo = this.getRepo(manager);
    const publicIds = items.map((item) => item.publicId);

    const existing = await repo.find({
      where: { publicId: In(publicIds) },
    });
    const existingMap = new Map(
      existing.map((media) => [media.publicId, media]),
    );

    const toSave: Media[] = [];

    for (const item of items) {
      const found = existingMap.get(item.publicId);
      if (!found) {
        this.logger.warn(
          `Skipping assignContentId for unknown publicId=${item.publicId}`,
        );
        continue;
      }

      if (found.ownerId !== ownerId) {
        this.logger.warn(
          `Blocked assignContentId ownership mismatch publicId=${item.publicId} expected=${found.ownerId} actual=${ownerId}`,
        );
        continue;
      }

      found.contentId = contentId;
      found.status = MediaStatus.ATTACHED;

      if (item.url) found.url = item.url;
      if (item.type) found.type = item.type;

      toSave.push(found);
    }

    if (toSave.length) {
      await repo.save(toSave);
      this.logger.log(
        `Assigned contentId=${contentId} to ${toSave.length} media items`,
      );
    }
  }
}
