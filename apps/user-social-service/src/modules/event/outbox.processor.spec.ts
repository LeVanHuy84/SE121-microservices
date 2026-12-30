import "reflect-metadata";
import { EventDestination, NotiTargetType } from "@repo/dtos";
import { OutboxProcessor } from "./outbox.processor";

describe("OutboxProcessor", () => {
  let db: any;
  let kafkaProducer: any;
  let notificationService: any;
  let processor: OutboxProcessor;

  beforeEach(() => {
    db = {
      select: jest.fn(),
      update: jest.fn(),
    };
    kafkaProducer = {
      sendMessage: jest.fn().mockResolvedValue(undefined),
    };
    notificationService = {
      sendNotification: jest.fn().mockResolvedValue(undefined),
    };
    processor = new OutboxProcessor(db, kafkaProducer, notificationService);
  });

  const mockSelectEvents = (events: any[]) => {
    db.select.mockReturnValueOnce({
      from: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnValue({
          orderBy: jest.fn().mockReturnValue({
            limit: jest.fn().mockResolvedValue(events),
          }),
        }),
      }),
    });
  };

  const mockLock = (rowCount: number) => {
    db.update.mockReturnValueOnce({
      set: jest.fn().mockReturnValue({
        where: jest.fn().mockResolvedValue({ rowCount }),
      }),
    });
  };

  it("skips batch when there are no pending events", async () => {
    mockSelectEvents([]);
    await processor.handleOutboxBatch();
    expect(kafkaProducer.sendMessage).not.toHaveBeenCalled();
    expect(notificationService.sendNotification).not.toHaveBeenCalled();
  });

  it("dispatches Kafka event with deterministic sorted partition key", async () => {
    mockSelectEvents([
      {
        id: "evt-1",
        destination: EventDestination.KAFKA,
        topic: "user-events",
        eventType: "friend.requested",
        payload: { userId: "u2", targetUserId: "u1" },
      },
    ]);
    mockLock(1);

    await processor.handleOutboxBatch();
    expect(kafkaProducer.sendMessage).toHaveBeenCalledWith(
      "user-events",
      {
        type: "friend.requested",
        payload: { userId: "u2", targetUserId: "u1" },
      },
      "u1::u2",
    );
  });

  it("dispatches RabbitMQ group notifications enriching actorName and actorAvatar", async () => {
    mockSelectEvents([
      {
        id: "evt-2",
        destination: EventDestination.RABBITMQ,
        topic: "notifications",
        eventType: "group.invited",
        payload: {
          receivers: ["r1", " ", "r2"],
          targetType: NotiTargetType.GROUP,
          targetId: "g1",
          content: "Invited to group",
        },
      },
    ]);
    mockLock(1);
    db.select.mockReturnValueOnce({
      from: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnValue({
          limit: jest
            .fn()
            .mockResolvedValue([
              { name: "Study Group", avatar: { url: "https://g.png" } },
            ]),
        }),
      }),
    });

    await processor.handleOutboxBatch();
    expect(notificationService.sendNotification).toHaveBeenCalledTimes(2);
    expect(notificationService.sendNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        requestId: "evt-2:r1",
        userId: "r1",
        payload: expect.objectContaining({
          actorName: "Study Group",
          actorAvatar: "https://g.png",
        }),
      }),
    );
  });

  it("unlocks event when Kafka send fails", async () => {
    mockSelectEvents([
      {
        id: "evt-3",
        destination: EventDestination.KAFKA,
        topic: "user-events",
        eventType: "user.updated",
        payload: { userId: "u1" },
      },
    ]);
    mockLock(1);
    kafkaProducer.sendMessage.mockRejectedValueOnce(new Error("Kafka down"));
    const whereUnlock = jest.fn().mockResolvedValue({ rowCount: 1 });
    db.update.mockReturnValueOnce({
      set: jest.fn().mockReturnValue({ where: whereUnlock }),
    });

    await processor.handleOutboxBatch();
    expect(whereUnlock).toHaveBeenCalled();
  });

  it("skips event when lock is not acquired", async () => {
    mockSelectEvents([
      {
        id: "evt-4",
        destination: EventDestination.KAFKA,
        topic: "user-events",
        eventType: "user.updated",
        payload: {},
      },
    ]);
    mockLock(0);

    await processor.handleOutboxBatch();
    expect(kafkaProducer.sendMessage).not.toHaveBeenCalled();
  });
});
