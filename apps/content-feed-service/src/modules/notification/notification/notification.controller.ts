import { TcpMessagePattern, RmqEventPattern } from "@repo/common";
import { Controller } from "@nestjs/common";
import { Ctx, Payload, RmqContext } from "@nestjs/microservices";
import {
  CursorPaginationDTO,
  GetNotificationQueryDto,
  NotificationCategory,
  NotificationSeverity,
  NotificationType,
  NotiTargetType,
  ProactiveInterventionDto,
} from "@repo/dtos";

import { ChatPushService } from "./chat-push.service";
import { NotificationService } from "./notification.service";

@Controller("notification")
export class NotificationController {
  constructor(
    private readonly notificationService: NotificationService,
    private readonly chatPushService: ChatPushService,
  ) {}

  @RmqEventPattern("create_notification")
  async handleNotification(@Payload() data: any, @Ctx() context: RmqContext) {
    const channel = context.getChannelRef();
    const originalMsg = context.getMessage();

    try {
      await this.notificationService.createAndEnqueue(
        data.createNotificationDto,
      );
      channel.ack(originalMsg);
    } catch (err) {
      console.error("Error processing notification message:", err);
      channel.nack(originalMsg, false, false);
    }
  }

  @RmqEventPattern("proactive.intervention")
  async handleProactiveIntervention(
    @Payload() dto: ProactiveInterventionDto,
    @Ctx() context: RmqContext,
  ) {
    const channel = context.getChannelRef();
    const originalMsg = context.getMessage();

    try {
      if (dto && dto.userId) {
        let message =
          "Dành vài phút lắng lại và chăm sóc tâm trạng của bạn hôm nay.";
        if (dto.resource?.title) {
          message = `Bài tập gợi ý: ${dto.resource.title}. Dành vài phút thực hành để giải tỏa tâm trí.`;
        } else if (dto.chatbotPromptContext) {
          message = dto.chatbotPromptContext;
        } else if (dto.hotlineInfo) {
          message = `Nếu bạn cần hỗ trợ khẩn cấp, đường dây nóng ${dto.hotlineInfo.organization} (${dto.hotlineInfo.number}) luôn sẵn sàng.`;
        }

        const isCrisis = dto.riskLevel === "CRISIS";
        const severity = isCrisis
          ? NotificationSeverity.CRITICAL
          : NotificationSeverity.WARNING;
        const title = isCrisis
          ? "Hỗ trợ tâm lý khẩn cấp"
          : "Góc chăm sóc sức khỏe tinh thần";

        const metadata = {
          riskLevel: dto.riskLevel,
          riskScore: dto.riskScore,
          triggers: dto.triggers,
          suggestedAction: dto.suggestedAction,
          resource: dto.resource,
          musicSuggestions: dto.musicSuggestions,
          chatbotPromptContext: dto.chatbotPromptContext,
          hotlineInfo: dto.hotlineInfo,
          timestamp: dto.timestamp ?? new Date(),
        };

        await this.notificationService.createAndEnqueue({
          userId: dto.userId,
          type: NotificationType.PROACTIVE_INTERVENTION,
          category: NotificationCategory.WELLNESS,
          severity,
          title,
          channels: [],
          metadata,
          payload: {
            targetType: NotiTargetType.SYSTEM_ALERT,
            targetId: dto.userId,
            actorName: "SentiMeta Wellness",
            content: message,
            category: NotificationCategory.WELLNESS,
            severity,
            title,
            metadata,
          },
          meta: {
            priority: isCrisis ? 1 : 2,
          },
        });
      }
      channel.ack(originalMsg);
    } catch (err) {
      console.error("Error processing proactive intervention event:", err);
      channel.nack(originalMsg, false, false);
    }
  }

  @RmqEventPattern("send_chat_push")
  async handleSendChatPush(@Payload() data: any, @Ctx() context: RmqContext) {
    const channel = context.getChannelRef();
    const originalMsg = context.getMessage();

    try {
      await this.chatPushService.enqueueChatPush(data.sendChatPushDto);
      channel.ack(originalMsg);
    } catch (err) {
      console.error("Error processing chat push message:", err);
      channel.nack(originalMsg, false, false);
    }
  }

  @RmqEventPattern("send_call_push")
  async handleSendCallPush(@Payload() data: any, @Ctx() context: RmqContext) {
    const channel = context.getChannelRef();
    const originalMsg = context.getMessage();

    try {
      await this.chatPushService.enqueueCallPush(data.sendCallPushDto);
      channel.ack(originalMsg);
    } catch (err) {
      console.error("Error processing call push message:", err);
      channel.nack(originalMsg, false, false);
    }
  }

  @RmqEventPattern("send_call_cancel_push")
  async handleSendCallCancelPush(
    @Payload() data: any,
    @Ctx() context: RmqContext,
  ) {
    const channel = context.getChannelRef();
    const originalMsg = context.getMessage();

    try {
      await this.chatPushService.enqueueCallCancelPush(data);
      channel.ack(originalMsg);
    } catch (err) {
      console.error("Error processing call cancel push message:", err);
      channel.nack(originalMsg, false, false);
    }
  }

  @RmqEventPattern("clear_chat_push_state")
  async handleClearChatPushState(
    @Payload() data: any,
    @Ctx() context: RmqContext,
  ) {
    const channel = context.getChannelRef();
    const originalMsg = context.getMessage();

    try {
      await this.chatPushService.clearChatPushState(data.clearChatPushStateDto);
      channel.ack(originalMsg);
    } catch (err) {
      console.error("Error clearing chat push state:", err);
      channel.nack(originalMsg, false, false);
    }
  }

  @TcpMessagePattern("get_notifications")
  findAll(@Payload() data: { userId: string; query: GetNotificationQueryDto }) {
    return this.notificationService.findByUser(data.userId, data.query);
  }

  @TcpMessagePattern("get_unread_count")
  getUnreadCount(@Payload() userId: string) {
    return this.notificationService.countUnread(userId);
  }

  @TcpMessagePattern("mark_read")
  markAsRead(@Payload() data: { id: string; userId?: string } | string) {
    if (typeof data === "string") {
      return this.notificationService.markRead(data);
    }
    return this.notificationService.markRead(data.id, data.userId);
  }

  @TcpMessagePattern("mark_read_all")
  markAllAsRead(@Payload() userId: string) {
    return this.notificationService.markAllRead(userId);
  }

  @TcpMessagePattern("delete_notification")
  remove(@Payload() data: { id: string; userId?: string } | string) {
    if (typeof data === "string") {
      return this.notificationService.removeById(data);
    }
    return this.notificationService.removeById(data.id, data.userId);
  }

  @TcpMessagePattern("delete_all_notifications")
  removeAll(@Payload() userId: string) {
    return this.notificationService.removeAll(userId);
  }
}
