import { Test, TestingModule } from "@nestjs/testing";
import { NotiTargetType } from "@repo/dtos";
import { RecentActivityBatch } from "./recent-activity.batch";
import { NotificationService } from "./rabbitmq/notification.service";
import { RecentActivityBufferService } from "./recent-activity.buffer.service";
import { UserService } from "../../user/user.service";

describe("RecentActivityBatch", () => {
  let service: RecentActivityBatch;

  const snapshotAndGetAll = jest.fn();
  const acknowledgeProcessingActivities = jest.fn();
  const requeueProcessingActivities = jest.fn();
  const sendNotification = jest.fn();
  const sendWithNotificationCooldown = jest.fn();
  const getBaseUsersBatch = jest.fn();

  beforeEach(async () => {
    jest.clearAllMocks();
    snapshotAndGetAll.mockResolvedValue({});
    acknowledgeProcessingActivities.mockResolvedValue(undefined);
    requeueProcessingActivities.mockResolvedValue(undefined);
    sendNotification.mockResolvedValue(undefined);
    sendWithNotificationCooldown
      .mockReset()
      .mockImplementation(async (_activity, send: () => Promise<void>) => {
        await send();
        return true;
      });
    getBaseUsersBatch.mockResolvedValue({});

    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        RecentActivityBatch,
        {
          provide: RecentActivityBufferService,
          useValue: {
            snapshotAndGetAll,
            sendWithNotificationCooldown,
            acknowledgeProcessingActivities,
            requeueProcessingActivities,
          },
        },
        {
          provide: UserService,
          useValue: {
            getBaseUsersBatch,
          },
        },
        {
          provide: NotificationService,
          useValue: {
            sendNotification,
          },
        },
      ],
    }).compile();

    service = moduleRef.get(RecentActivityBatch);
  });

  it("should acknowledge successful notifications with a stable request id", async () => {
    snapshotAndGetAll.mockResolvedValue({
      "friendship_request:target-1:actor-1": {
        actorId: "actor-1",
        targetId: "target-1",
        type: "friendship_request",
      },
    });
    getBaseUsersBatch.mockResolvedValue({
      "actor-1": {
        id: "actor-1",
        firstName: "An",
        lastName: "Tran",
        avatarUrl: "avatar-1",
      },
    });

    await service.flushRecentActivities();

    expect(sendNotification).toHaveBeenCalledWith({
      id: expect.any(String),
      eventType: "friendship_request",
      userId: "target-1",
      payload: {
        targetType: NotiTargetType.USER,
        actorName: "Tran An",
        actorAvatar: "avatar-1",
        targetId: "actor-1",
        content: "",
      },
    });
    expect(acknowledgeProcessingActivities).toHaveBeenCalledWith([
      "friendship_request:target-1:actor-1",
    ]);
    expect(requeueProcessingActivities).toHaveBeenCalledWith([]);

    const firstRequestId = sendNotification.mock.calls[0][0].id;
    await service.flushRecentActivities();
    const secondRequestId = sendNotification.mock.calls[1][0].id;
    expect(secondRequestId).toBe(firstRequestId);
  });

  it("acknowledges a suppressed activity without publishing it", async () => {
    const activityKey = "friendship_request:target-1:actor-1";
    const activity = {
      actorId: "actor-1",
      targetId: "target-1",
      type: "friendship_request",
    };
    snapshotAndGetAll.mockResolvedValue({ [activityKey]: activity });
    getBaseUsersBatch.mockResolvedValue({ "actor-1": { firstName: "An" } });
    sendWithNotificationCooldown.mockResolvedValueOnce(false);

    await service.flushRecentActivities();

    expect(sendWithNotificationCooldown).toHaveBeenCalledWith(
      activity,
      expect.any(Function),
    );
    expect(sendNotification).not.toHaveBeenCalled();
    expect(acknowledgeProcessingActivities).toHaveBeenCalledWith([activityKey]);
    expect(requeueProcessingActivities).toHaveBeenCalledWith([]);
  });

  it("should requeue failed notifications and drop activities with missing actors", async () => {
    snapshotAndGetAll.mockResolvedValue({
      "friendship_request:target-1:actor-1": {
        actorId: "actor-1",
        targetId: "target-1",
        type: "friendship_request",
      },
      "friendship_accept:target-2:actor-2": {
        actorId: "actor-2",
        targetId: "target-2",
        type: "friendship_accept",
      },
    });
    getBaseUsersBatch.mockResolvedValue({
      "actor-1": {
        id: "actor-1",
        firstName: "An",
        lastName: "Tran",
        avatarUrl: "avatar-1",
      },
    });
    sendNotification.mockRejectedValueOnce(
      new Error("notification unavailable"),
    );

    await service.flushRecentActivities();

    expect(acknowledgeProcessingActivities).toHaveBeenCalledWith([
      "friendship_accept:target-2:actor-2",
    ]);
    expect(requeueProcessingActivities).toHaveBeenCalledWith([
      {
        actorId: "actor-1",
        targetId: "target-1",
        type: "friendship_request",
      },
    ]);
  });
});
