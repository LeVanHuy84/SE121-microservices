import { Injectable, Optional } from "@nestjs/common";
import {
  ActivityType,
  AnalysisEventType,
  CreatedAnalysisEventPayload,
  EventDestination,
  EventTopic,
  MediaResourceType,
  MediaType,
  MediaVisibility,
  TargetType,
  UpdatedAnalysisEventPayload,
  UserActivityLogPayload,
} from "@repo/dtos";
import { injectTraceContext } from "@repo/common";
import { OutboxEvent } from "src/entities/outbox.entity";
import { CloudinaryService } from "../../media/cloudinary/cloudinary.service";

@Injectable()
export class OutboxService {
  constructor(
    @Optional() private readonly cloudinary?: CloudinaryService,
  ) {}

  private resolveAnalysisImageUrl(item: {
    url?: string;
    publicId?: string;
    visibility?: MediaVisibility;
  }): string {
    if (
      item.visibility === MediaVisibility.AUTHENTICATED &&
      item.publicId &&
      this.cloudinary
    ) {
      return this.cloudinary.generateSignedDeliveryUrl(
        item.publicId,
        MediaResourceType.IMAGE,
        MediaVisibility.AUTHENTICATED,
      );
    }
    return item.url || "";
  }

  async createAnalysisEvent(manager: any, targetType: TargetType, entity: any) {
    let imageUrls: string[] = [];

    switch (targetType) {
      case TargetType.POST:
        imageUrls = entity.media?.length
          ? entity.media
              .filter((item: any) => item.type === MediaType.IMAGE)
              .map((item: any) => this.resolveAnalysisImageUrl(item))
              .filter(Boolean)
          : [];
        break;

      case TargetType.COMMENT:
        imageUrls =
          entity.media && entity.media.type === MediaType.IMAGE
            ? [this.resolveAnalysisImageUrl(entity.media)].filter(Boolean)
            : [];
        break;

      default:
        return null;
    }

    const payload: CreatedAnalysisEventPayload = {
      userId: entity.userId,
      targetId: entity.id,
      targetType,
      content: entity.content,
      imageUrls,
    };

    const outbox = manager.create(OutboxEvent, {
      topic: EventTopic.ANALYSIS,
      destination: EventDestination.KAFKA,
      eventType: AnalysisEventType.CREATED,
      payload: injectTraceContext(payload),
    });

    return await manager.save(outbox);
  }

  async updatedAnalysisEvent(
    manager: any,
    targetType: TargetType,
    targetId: string,
    newContent: string,
    userId?: string,
    imageUrls: string[] = [],
  ) {
    const payload: UpdatedAnalysisEventPayload = {
      targetId,
      targetType,
      userId,
      content: newContent,
      imageUrls,
    };

    const outbox = manager.create(OutboxEvent, {
      topic: EventTopic.ANALYSIS,
      destination: EventDestination.KAFKA,
      eventType: AnalysisEventType.UPDATED,
      payload: injectTraceContext(payload),
    });

    return await manager.save(outbox);
  }

  async createUserActivityEvent(
    manager: any,
    activityType: ActivityType,
    payload: UserActivityLogPayload,
  ) {
    const outbox = manager.create(OutboxEvent, {
      topic: EventTopic.USER_ACTIVITY_LOG,
      destination: EventDestination.KAFKA,
      eventType: activityType,
      payload: injectTraceContext(payload),
    });
    return await manager.save(outbox);
  }
}
