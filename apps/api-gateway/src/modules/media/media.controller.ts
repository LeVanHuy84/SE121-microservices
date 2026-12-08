import { InjectRedis } from "@nestjs-modules/ioredis";
import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Post,
  Req,
} from "@nestjs/common";
import { ClientProxy } from "@nestjs/microservices";
import {
  AbandonMediaUploadDTO,
  ConfirmMediaUploadDTO,
  CreateDownloadUrlRequestDTO,
  CreateUploadSignatureRequestDTO,
  MEDIA_PURPOSE_LIMITS,
  MediaPurpose,
  SystemRole,
} from "@repo/dtos";
import Redis from "ioredis";
import { lastValueFrom } from "rxjs";
import { MICROSERVICES_CLIENTS } from "src/common/constants";
import { CurrentUserId } from "src/common/decorators/current-user-id.decorator";

@Controller("media")
export class MediaController {
  private readonly signatureRateLimitPerMin = 30;
  private readonly dailyByteQuota = 200 * 1024 * 1024; // 200 MB/user/day

  constructor(
    @Inject(MICROSERVICES_CLIENTS.CONTENT_FEED_SERVICE)
    private readonly contentFeedClient: ClientProxy,
    @Inject(MICROSERVICES_CLIENTS.CHAT_SERVICE)
    private readonly chatClient: ClientProxy,
    @InjectRedis() private readonly redis: Redis,
  ) {}

  private async enforceUploadLimits(
    userId: string,
    requestedBytes: number,
    isAdmin: boolean,
  ) {
    const rateKey = `media:sig:rate:${userId}`;
    const count = await this.redis.incr(rateKey);
    if (count === 1) {
      await this.redis.expire(rateKey, 60);
    }
    if (count > this.signatureRateLimitPerMin) {
      throw new HttpException(
        "Too many upload signature requests. Please try again later.",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (!isAdmin) {
      const today = new Date().toISOString().slice(0, 10);
      const quotaKey = `media:quota:bytes:${userId}:${today}`;
      const usedRaw = await this.redis.get(quotaKey);
      const usedBytes = usedRaw ? parseInt(usedRaw, 10) : 0;

      if (usedBytes + requestedBytes > this.dailyByteQuota) {
        throw new HttpException(
          "Daily media upload byte quota exceeded.",
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }
  }

  private async recordDailyQuotaUsage(
    userId: string,
    bytes: number,
    isAdmin: boolean,
  ) {
    if (isAdmin || bytes <= 0) return;
    const today = new Date().toISOString().slice(0, 10);
    const quotaKey = `media:quota:bytes:${userId}:${today}`;
    const newTotal = await this.redis.incrby(quotaKey, bytes);
    if (newTotal === bytes) {
      await this.redis.expire(quotaKey, 86400);
    }
  }

  @Post("upload-signature")
  async createUploadSignature(
    @CurrentUserId() userId: string,
    @Body() dto: CreateUploadSignatureRequestDTO,
    @Req() req: { user?: { role?: SystemRole } },
  ) {
    const isAdmin = req.user?.role === SystemRole.ADMIN;
    const rule = MEDIA_PURPOSE_LIMITS[dto.purpose];

    if (
      (rule?.requiresAdmin ||
        dto.purpose === MediaPurpose.MUSIC_AUDIO ||
        dto.purpose === MediaPurpose.MUSIC_COVER) &&
      !isAdmin
    ) {
      throw new ForbiddenException(
        "Admin role is required to upload music media",
      );
    }

    await this.enforceUploadLimits(userId, dto.size, isAdmin);

    const ticket = await lastValueFrom(
      this.contentFeedClient.send("media.createUploadSignature", {
        ownerId: userId,
        dto,
      }),
    );

    await this.recordDailyQuotaUsage(userId, dto.size, isAdmin);
    return ticket;
  }

  @Post("confirm")
  confirmUpload(
    @CurrentUserId() userId: string,
    @Body() dto: ConfirmMediaUploadDTO,
  ) {
    return this.contentFeedClient.send("media.confirmUpload", {
      ownerId: userId,
      dto,
    });
  }

  @Post("abandon")
  abandonUpload(
    @CurrentUserId() userId: string,
    @Body() dto: AbandonMediaUploadDTO,
  ) {
    return this.contentFeedClient.send("media.abandonUpload", {
      ownerId: userId,
      publicIds: dto.publicIds,
    });
  }

  @Post("download-url")
  async createDownloadUrl(
    @CurrentUserId() userId: string,
    @Body() dto: CreateDownloadUrlRequestDTO,
  ) {
    if (!dto.conversationId) {
      throw new BadRequestException(
        "conversationId is required to download chat attachments",
      );
    }

    try {
      const conversation = await lastValueFrom(
        this.chatClient.send("getConversationById", {
          userId,
          conversationId: dto.conversationId,
        }),
      );
      if (!conversation) {
        throw new ForbiddenException(
          "You do not have access to this conversation",
        );
      }
    } catch (error) {
      if (error instanceof ForbiddenException) {
        throw error;
      }
      throw new ForbiddenException(
        "You do not have access to this conversation",
      );
    }

    return lastValueFrom(
      this.contentFeedClient.send("media.createDownloadUrl", {
        publicId: dto.publicId,
      }),
    );
  }
}
