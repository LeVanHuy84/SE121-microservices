import { ValidationPipe } from "@nestjs/common";
import { getModelToken } from "@nestjs/mongoose";
import { Test, TestingModule } from "@nestjs/testing";
import {
  CreateNotificationDto,
  GetNotificationQueryDto,
  NotificationType,
  NotiTargetType,
} from "@repo/dtos";
import { Notification } from "../mongo/schema/notification.schema";
import { UserPreferenceService } from "../user-preference/user-preference.service";
import { NotificationService } from "./notification.service";
import { TemplateService } from "./template.service";
import { FirebaseService } from "../firebase/firebase.service";
import { DeviceTokenService } from "../firebase/device-token.service";

import { NotificationPolicyService } from "./services/notification-policy.service";
import { NotificationDispatcherService } from "./services/notification-dispatcher.service";

describe("NotificationService (unit)", () => {
  let service: NotificationService;
  const find = jest.fn();
  const findOne = jest.fn();
  let notificationQueue: { add: jest.Mock };
  let policyService: any;
  let dispatcherService: any;

  beforeEach(async () => {
    find.mockReset();
    findOne.mockReset().mockReturnValue({
      lean: jest.fn().mockResolvedValue(null),
    });
    notificationQueue = { add: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationService,
        {
          provide: getModelToken(Notification.name),
          useValue: {
            find,
            findOne,
            create: jest
              .fn()
              .mockImplementation((dto) =>
                Promise.resolve({ ...dto, _id: "123", toObject: () => dto }),
              ),
          },
        },
        {
          provide: TemplateService,
          useValue: {
            render: jest.fn().mockReturnValue("Xin chao"),
            renderTemplate: jest.fn().mockReturnValue({
              title: "Thong bao",
              body: "Xin chao",
              data: {},
              delivery: { androidChannelId: "general" },
            }),
          },
        },
        {
          provide: NotificationPolicyService,
          useValue: {
            evaluatePolicy: jest.fn().mockResolvedValue({ allowed: true }),
            releaseSlot: jest.fn().mockResolvedValue(undefined),
          },
        },
        {
          provide: NotificationDispatcherService,
          useValue: {
            dispatchToQueue: jest.fn(),
          },
        },
        {
          provide: FirebaseService,
          useValue: {
            sendToMultipleDevices: jest.fn().mockResolvedValue({
              successCount: 1,
              failureCount: 0,
              invalidTokens: [],
            }),
          },
        },
        {
          provide: DeviceTokenService,
          useValue: {
            getActiveTokensByUserId: jest
              .fn()
              .mockResolvedValue([{ token: "test-token", platform: "ios" }]),
            markTokensAsInvalid: jest.fn(),
          },
        },
        { provide: "BullQueue_notifications", useValue: notificationQueue },
      ],
    }).compile();

    service = module.get<NotificationService>(NotificationService);
    policyService = module.get(NotificationPolicyService);
    dispatcherService = module.get(NotificationDispatcherService);
  });

  it.each([
    [{ isRead: "false" }, "unread"],
    [{ isRead: "true" }, "read"],
    [{}, { $ne: "suppressed" }],
  ])("applies notification query %j in MongoDB", async (rawQuery, status) => {
    find.mockReturnValue({
      sort: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue([]),
    });
    const pipe = new ValidationPipe({
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    });
    const query: GetNotificationQueryDto = await pipe.transform(rawQuery, {
      type: "query",
      metatype: GetNotificationQueryDto,
    });

    await service.findByUser("user1", query);

    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "user1", status }),
    );
  });

  it("should create notification and enqueue delivery job", async () => {
    const dto = {
      userId: "user1",
      type: "welcome",
      payload: { targetType: "user", targetId: "1", content: "hello" } as any,
      channels: [],
    };
    const result = await service.createAndEnqueue(dto);

    expect(result._id).toBeDefined();
    expect(dispatcherService.dispatchToQueue).toHaveBeenCalledWith(
      expect.objectContaining({ _id: "123" }),
      undefined,
    );
  });

  it("should schedule notification via Bull if sendAt is in future", async () => {
    const future = new Date(Date.now() + 10000);
    const dto: CreateNotificationDto = {
      requestId: "req-1",
      userId: "user1",
      type: "reminder",
      payload: { targetType: "user", targetId: "1", content: "hello" } as any,
      channels: [],
      sendAt: future,
    };
    const result = await service.createAndEnqueue(dto);

    expect(dispatcherService.dispatchToQueue).toHaveBeenCalled();
    expect(result._id).toBeDefined();
    expect(findOne).toHaveBeenCalledWith({
      requestId: "req-1",
      userId: "user1",
    });
  });

  const friendshipRequest: CreateNotificationDto = {
    requestId: "same-stable-request-id",
    userId: "recipient",
    type: NotificationType.FRIENDSHIP_REQUEST,
    payload: {
      targetType: NotiTargetType.USER,
      targetId: "sender",
      content: "",
    },
    channels: [],
  };

  it.each([
    NotificationType.FRIENDSHIP_REQUEST,
    NotificationType.FRIENDSHIP_ACCEPT,
  ])("does not query Mongo for duplicate %s notifications", async (type) => {
    await service.createAndEnqueue({ ...friendshipRequest, type });
    expect(findOne).not.toHaveBeenCalled();
    expect(dispatcherService.dispatchToQueue).toHaveBeenCalledTimes(1);
  });

  it("should persist a rate-limited notification when burst limit is exceeded", async () => {
    policyService.evaluatePolicy.mockResolvedValue({
      allowed: false,
      reason: "burst",
      dailyCount: 4,
      burstCount: 4,
    });

    const result = await service.createAndEnqueue({
      userId: "user1",
      type: "comment",
      payload: { targetType: "user", targetId: "1", content: "hello" } as any,
      channels: [],
    });

    expect(dispatcherService.dispatchToQueue).not.toHaveBeenCalled();
    expect((result as any).meta).toEqual(
      expect.objectContaining({
        rateLimited: true,
        rateLimitReason: "burst",
      }),
    );
  });

  it("should rollback reserved rate-limit slot when enqueue fails", async () => {
    dispatcherService.dispatchToQueue.mockRejectedValue(
      new Error("queue down"),
    );

    await expect(
      service.createAndEnqueue({
        userId: "user1",
        type: "comment",
        payload: { targetType: "user", targetId: "1", content: "hello" } as any,
        channels: [],
      }),
    ).rejects.toThrow("queue down");

    expect(policyService.releaseSlot).toHaveBeenCalledWith("user1", "comment");
  });
});
