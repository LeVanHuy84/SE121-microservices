import "reflect-metadata";
import { NotificationProcessor } from "./notification.proccessor";
import { NotificationDeliveryError } from "./notification-delivery.error";

describe("NotificationProcessor", () => {
  const createDeps = () => {
    const notificationService = { findById: jest.fn() };
    const dispatcherService = {
      publishToChannels: jest.fn().mockResolvedValue(undefined),
    };
    const chatPushService = {
      sendChatPush: jest.fn().mockResolvedValue(undefined),
      sendCallPush: jest.fn().mockResolvedValue(undefined),
      sendCallCancelPush: jest.fn().mockResolvedValue(undefined),
    };
    const processor = new NotificationProcessor(
      notificationService as any,
      dispatcherService as any,
      chatPushService as any,
    );
    return {
      processor,
      notificationService,
      dispatcherService,
      chatPushService,
    };
  };

  it("handles regular, chat push, call push, and call cancel push jobs", async () => {
    const {
      processor,
      notificationService,
      dispatcherService,
      chatPushService,
    } = createDeps();

    notificationService.findById.mockResolvedValueOnce(null);
    await processor.handleSend({
      name: "reg",
      id: "1",
      data: { id: "n1" },
    } as any);
    expect(dispatcherService.publishToChannels).not.toHaveBeenCalled();

    notificationService.findById.mockResolvedValueOnce({ id: "n2" });
    await processor.handleSend({
      name: "reg",
      id: "2",
      data: { id: "n2" },
    } as any);
    expect(dispatcherService.publishToChannels).toHaveBeenCalledWith({
      id: "n2",
    });

    await processor.handleChatPush({ data: { sendChatPushDto: {} } } as any);
    await processor.handleCallPush({ data: { sendCallPushDto: {} } } as any);
    await processor.handleCallCancelPush({ data: { callId: "c1" } } as any);
    expect(chatPushService.sendChatPush).toHaveBeenCalled();
    expect(chatPushService.sendCallPush).toHaveBeenCalled();
    expect(chatPushService.sendCallCancelPush).toHaveBeenCalled();
  });

  it("swallows non-retryable NotificationDeliveryError and rethrows retryable/unknown errors", async () => {
    const { processor, chatPushService } = createDeps();

    chatPushService.sendChatPush.mockRejectedValueOnce(
      new NotificationDeliveryError("permanent", { retryable: false }),
    );
    await expect(
      processor.handleChatPush({ name: "chat", id: "1", data: {} } as any),
    ).resolves.toBeUndefined();

    chatPushService.sendCallPush.mockRejectedValueOnce(new Error("boom"));
    await expect(
      processor.handleCallPush({ name: "call", id: "2", data: {} } as any),
    ).rejects.toThrow("boom");

    processor.onJobFailed(
      { name: "chat", id: "1", attemptsMade: 3 } as any,
      new Error("fail"),
    );
    processor.onQueueError(new Error("queue err"));
  });
});
