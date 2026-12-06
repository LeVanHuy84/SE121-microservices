import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import {
  CreateNotificationDto,
  CursorPageResponse,
  GetNotificationQueryDto,
  NotificationCategory,
  NotificationResponseDto,
  NotificationSeverity,
  NotificationType,
} from "@repo/dtos";
import { plainToInstance } from "class-transformer";
import { Model } from "mongoose";
import { Notification } from "../mongo/schema/notification.schema";
import { NotificationDispatcherService } from "./services/notification-dispatcher.service";
import { NotificationPolicyService } from "./services/notification-policy.service";
import { TemplateService } from "./template.service";

@Injectable()
export class NotificationService {
  constructor(
    @InjectModel(Notification.name)
    private readonly notificationModel: Model<Notification>,
    private readonly templateService: TemplateService,
    private readonly policyService: NotificationPolicyService,
    private readonly dispatcherService: NotificationDispatcherService,
  ) {}

  async createAndEnqueue(dto: CreateNotificationDto) {
    if (
      dto.requestId &&
      dto.type !== NotificationType.FRIENDSHIP_REQUEST &&
      dto.type !== NotificationType.FRIENDSHIP_ACCEPT
    ) {
      const exists = await this.notificationModel
        .findOne({ requestId: dto.requestId, userId: dto.userId })
        .lean();
      if (exists) {
        return this.toResponseDto(exists);
      }
    }

    const category =
      dto.category ?? dto.payload?.category ?? this.inferCategory(dto.type);
    const severity =
      dto.severity ?? dto.payload?.severity ?? this.inferSeverity(dto.type);
    const actionUrl = dto.actionUrl ?? dto.payload?.actionUrl;
    const metadata = dto.metadata ?? dto.payload?.metadata;

    const policyResult = await this.policyService.evaluatePolicy(
      dto.userId,
      dto.type,
      category,
      severity,
    );

    if (!policyResult.allowed) {
      if (policyResult.suppressed) {
        return this.notificationModel.create({
          requestId: dto.requestId,
          userId: dto.userId,
          type: dto.type,
          category,
          severity,
          actionUrl,
          metadata,
          payload: dto.payload,
          message: null,
          channels: [],
          status: "suppressed",
          meta: { suppressed: true },
        });
      } else {
        return this.notificationModel.create({
          requestId: dto.requestId,
          userId: dto.userId,
          type: dto.type,
          category,
          severity,
          actionUrl,
          metadata,
          payload: dto.payload,
          message: null,
          channels: [],
          status: "suppressed",
          meta: {
            rateLimited: true,
            rateLimitReason: policyResult.reason,
            dailyCount: policyResult.dailyCount,
            burstCount: policyResult.burstCount,
          },
        });
      }
    }

    try {
      const renderedTemplate = this.templateService.renderTemplate(
        dto.type,
        dto.payload,
      );
      const title = dto.title ?? dto.payload?.title ?? renderedTemplate.title;
      const sendAt = dto.sendAt ? new Date(dto.sendAt) : undefined;

      const doc = await this.notificationModel.create({
        requestId: dto.requestId,
        userId: dto.userId,
        type: dto.type,
        category,
        severity,
        title,
        actionUrl,
        metadata,
        payload: dto.payload,
        message: renderedTemplate.body,
        channels: [], // Deprecated, we no longer store allowedChannels here
        sendAt,
        status: "unread",
        meta: dto.meta || {},
      });

      await this.dispatcherService.dispatchToQueue(doc as any, sendAt);

      return doc;
    } catch (error) {
      await this.policyService.releaseSlot(dto.userId, dto.type);
      throw error;
    }
  }

  async findById(id: string) {
    const doc = await this.notificationModel.findById(id).lean();
    return doc ? this.toResponseDto(doc) : null;
  }

  async findByUser(
    userId: string,
    query: GetNotificationQueryDto,
  ): Promise<CursorPageResponse<NotificationResponseDto>> {
    const limit = query.limit;
    const mongoQuery: any = {
      userId,
      "meta.suppressed": { $ne: true },
      "meta.rateLimited": { $ne: true },
    };
    if (query.cursor) {
      mongoQuery.createdAt = { $lt: new Date(parseInt(query.cursor, 10)) };
    }
    if (query.type) {
      mongoQuery.type = query.type;
    }
    if (query.category) {
      const legacyTypes = this.getTypesForCategory(query.category);
      mongoQuery.$or = [
        { category: query.category },
        { category: { $exists: false }, type: { $in: legacyTypes } },
      ];
    }
    if (query.isRead !== undefined) {
      mongoQuery.status = query.isRead ? "read" : "unread";
    } else {
      mongoQuery.status = { $ne: "suppressed" };
    }

    const dbItems = await this.notificationModel
      .find(mongoQuery)
      .sort({ createdAt: -1 })
      .limit(limit + 1)
      .lean();

    if (dbItems.length > 0) {
      const hasNext = dbItems.length > limit;
      const items = dbItems.slice(0, limit);
      const lastItem = items.length > 0 ? items[items.length - 1] : null;
      const nextCursor =
        hasNext && (lastItem as any)?.createdAt
          ? new Date((lastItem as any).createdAt).getTime().toString()
          : null;

      return new CursorPageResponse(
        this.toResponseDtos(items),
        nextCursor,
        hasNext,
      );
    }

    return new CursorPageResponse([], null, false);
  }

  async markRead(id: string, userId?: string) {
    const filter = userId ? { _id: id, userId } : { _id: id };
    const doc = await this.notificationModel.findOneAndUpdate(
      filter,
      { status: "read" },
      { new: true },
    );
    return doc ? this.toResponseDto(doc.toObject()) : null;
  }

  async markAllRead(userId: string) {
    const result = await this.notificationModel.updateMany(
      { userId, status: "unread" },
      { status: "read", updatedAt: new Date() },
    );
    return { modifiedCount: result.modifiedCount };
  }

  async removeById(id: string, userId?: string) {
    const filter = userId ? { _id: id, userId } : { _id: id };
    await this.notificationModel.findOneAndDelete(filter);
    return { success: true };
  }

  async removeAll(userId: string) {
    await this.notificationModel.deleteMany({ userId });
    return { success: true };
  }

  async countUnread(userId: string): Promise<number> {
    return this.notificationModel.countDocuments({
      userId,
      status: "unread",
      "meta.suppressed": { $ne: true },
      "meta.rateLimited": { $ne: true },
    });
  }

  private toResponseDtos(items: any[]): NotificationResponseDto[] {
    return items.map((item) => this.toResponseDto(item));
  }

  private toResponseDto(item: any): NotificationResponseDto {
    const type = item?.type ?? NotificationType.BASE_NOTI;
    const payload = item?.payload ?? {};
    const category =
      item?.category ?? payload?.category ?? this.inferCategory(type);
    const severity =
      item?.severity ?? payload?.severity ?? this.inferSeverity(type);
    const title =
      item?.title ??
      payload?.title ??
      this.templateService.renderTemplate(type, payload).title;
    const actionUrl = item?.actionUrl ?? payload?.actionUrl;
    const metadata = item?.metadata ?? payload?.metadata;

    return plainToInstance(
      NotificationResponseDto,
      {
        ...item,
        category,
        severity,
        title,
        actionUrl,
        metadata,
      },
      {},
    );
  }

  private inferCategory(type: string): NotificationCategory {
    switch (type) {
      case NotificationType.REACTION:
      case NotificationType.COMMENT:
      case NotificationType.REPLY_COMMENT:
      case NotificationType.SHARE:
        return NotificationCategory.INTERACTION;
      case NotificationType.FOLLOW:
      case NotificationType.FRIENDSHIP_REQUEST:
      case NotificationType.FRIENDSHIP_ACCEPT:
        return NotificationCategory.SOCIAL;
      case NotificationType.GROUP_NOTI:
      case NotificationType.GROUP_INVITE:
        return NotificationCategory.GROUP;
      case NotificationType.CONTENT_WARNING:
      case NotificationType.CONTENT_BLOCKED:
      case NotificationType.RESOLVE_CONTENT:
        return NotificationCategory.MODERATION;
      case NotificationType.CONTENT_SUPPORT:
      case NotificationType.PROACTIVE_INTERVENTION:
        return NotificationCategory.WELLNESS;
      default:
        return NotificationCategory.SYSTEM;
    }
  }

  private inferSeverity(type: string): NotificationSeverity {
    switch (type) {
      case NotificationType.CONTENT_BLOCKED:
      case NotificationType.RESOLVE_CONTENT:
      case NotificationType.PROACTIVE_INTERVENTION:
        return NotificationSeverity.CRITICAL;
      case NotificationType.CONTENT_WARNING:
        return NotificationSeverity.WARNING;
      default:
        return NotificationSeverity.INFO;
    }
  }

  private getTypesForCategory(category: NotificationCategory): string[] {
    switch (category) {
      case NotificationCategory.INTERACTION:
        return [
          NotificationType.REACTION,
          NotificationType.COMMENT,
          NotificationType.REPLY_COMMENT,
          NotificationType.SHARE,
        ];
      case NotificationCategory.SOCIAL:
        return [
          NotificationType.FOLLOW,
          NotificationType.FRIENDSHIP_REQUEST,
          NotificationType.FRIENDSHIP_ACCEPT,
        ];
      case NotificationCategory.GROUP:
        return [NotificationType.GROUP_NOTI, NotificationType.GROUP_INVITE];
      case NotificationCategory.MODERATION:
        return [
          NotificationType.CONTENT_WARNING,
          NotificationType.CONTENT_BLOCKED,
          NotificationType.RESOLVE_CONTENT,
        ];
      case NotificationCategory.WELLNESS:
        return [
          NotificationType.CONTENT_SUPPORT,
          NotificationType.PROACTIVE_INTERVENTION,
        ];
      case NotificationCategory.SYSTEM:
      default:
        return [NotificationType.BASE_NOTI];
    }
  }
}
