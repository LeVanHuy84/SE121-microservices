import "reflect-metadata";
import { NotificationController } from "./notification.controller";

describe("NotificationController", () => {
  const createDeps = () => {
    const notificationService = {
      createAndEnqueue: jest.fn().mockResolvedValue(undefined),
      findByUser: jest.fn().mockResolvedValue([]),
      countUnread: jest.fn().mockResolvedValue(3),
      markRead: jest.fn().mockResolvedValue(true),
      markAllRead: jest.fn().mockResolvedValue(true),
      removeById: jest.fn().mockResolvedValue(true),
      removeAll: jest.fn().mockResolvedValue(true),
    };
    const chatPushService = {
      enqueueChatPush: jest.fn().mockResolvedValue(undefined),
      enqueueCallPush: jest.fn().mockResolvedValue(undefined),
      enqueueCallCancelPush: jest.fn().mockResolvedValue(undefined),
      clearChatPushState: jest.fn().mockResolvedValue(undefined),
    };
    const channel = { ack: jest.fn(), nack: jest.fn() };
    const ctx = {
      getChannelRef: () => channel,
      getMessage: () => ({ id: "msg" }),
    } as any;
    const controller = new NotificationController(
      notificationService as any,
      chatPushService as any,
    );
    return { controller, notificationService, chatPushService, channel, ctx };
  };

  it("handles RMQ notification, proactive intervention, and push events with ack/nack", async () => {
    const { controller, notificationService, chatPushService, channel, ctx } =
      createDeps();

    await controller.handleNotification({ createNotificationDto: {} }, ctx);
    await controller.handleProactiveIntervention(
      {
        userId: "u1",
        riskLevel: "CRISIS",
        resource: { title: "Breath" },
      } as any,
      ctx,
    );
    await controller.handleProactiveIntervention(
      {
        userId: "u1",
        riskLevel: "HIGH",
        hotlineInfo: { organization: "VN", number: "111" },
      } as any,
      ctx,
    );
    await controller.handleSendChatPush({ sendChatPushDto: {} }, ctx);
    await controller.handleSendCallPush({ sendCallPushDto: {} }, ctx);
    await controller.handleSendCallCancelPush({ callId: "c1" }, ctx);
    await controller.handleClearChatPushState(
      { clearChatPushStateDto: {} },
      ctx,
    );

    expect(channel.ack).toHaveBeenCalledTimes(7);
    expect(notificationService.createAndEnqueue).toHaveBeenCalledTimes(3);
    expect(chatPushService.enqueueChatPush).toHaveBeenCalled();

    notificationService.createAndEnqueue.mockRejectedValueOnce(
      new Error("fail"),
    );
    await controller.handleNotification({ createNotificationDto: {} }, ctx);
    expect(channel.nack).toHaveBeenCalledWith({ id: "msg" }, false, false);
  });

  it("handles TCP message patterns for string and object payloads", async () => {
    const { controller, notificationService } = createDeps();

    await controller.findAll({ userId: "u1", query: {} as any });
    expect(await controller.getUnreadCount("u1")).toBe(3);
    await controller.markAsRead("n1");
    await controller.markAsRead({ id: "n2", userId: "u1" });
    await controller.markAllAsRead("u1");
    await controller.remove("n1");
    await controller.remove({ id: "n2", userId: "u1" });
    await controller.removeAll("u1");

    expect(notificationService.markRead).toHaveBeenCalledWith("n1");
    expect(notificationService.markRead).toHaveBeenCalledWith("n2", "u1");
    expect(notificationService.removeById).toHaveBeenCalledWith("n1");
    expect(notificationService.removeById).toHaveBeenCalledWith("n2", "u1");
  });
});
