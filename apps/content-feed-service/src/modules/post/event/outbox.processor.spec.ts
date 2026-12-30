import "reflect-metadata";
import { EventDestination } from "@repo/dtos";
import { OutboxProcessor } from "./outbox.processor";

describe("OutboxProcessor", () => {
  const createDeps = (events: any[] = [], affected = 1) => {
    const qbSelect = {
      where: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue(events),
    };
    const qbUpdate = {
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ affected }),
    };
    const outboxRepo = {
      createQueryBuilder: jest
        .fn()
        .mockReturnValueOnce(qbSelect)
        .mockReturnValue(qbUpdate),
      update: jest.fn().mockResolvedValue(undefined),
    };
    const kafkaProducer = {
      sendMessage: jest.fn().mockResolvedValue(undefined),
    };
    const notificationService = {
      sendNotification: jest.fn().mockResolvedValue(undefined),
    };
    const processor = new OutboxProcessor(
      outboxRepo as any,
      kafkaProducer as any,
      notificationService as any,
    );
    return { processor, outboxRepo, kafkaProducer, notificationService };
  };

  it("dispatches Kafka, RabbitMQ, and skips unknown destinations cleanly", async () => {
    const { processor, kafkaProducer, notificationService } = createDeps([
      {
        id: "e1",
        destination: EventDestination.KAFKA,
        topic: "post-events",
        eventType: "POST_CREATED",
        payload: { postId: "p1" },
      },
      {
        id: "e2",
        destination: EventDestination.RABBITMQ,
        topic: "noti",
        eventType: "comment",
        payload: { receivers: ["u1", ""], targetId: "p1", content: "hi" },
      },
      {
        id: "e3",
        destination: "UNKNOWN",
        topic: "x",
        eventType: "y",
        payload: {},
      },
    ]);

    await processor.handleOutboxBatch();
    expect(kafkaProducer.sendMessage).toHaveBeenCalledWith(
      "post-events",
      { type: "POST_CREATED", payload: { postId: "p1" } },
      "e1",
    );
    expect(notificationService.sendNotification).toHaveBeenCalledTimes(1);
  });

  it("rolls back processed flag when sending fails", async () => {
    const { processor, outboxRepo, kafkaProducer } = createDeps([
      {
        id: "e-fail",
        destination: EventDestination.KAFKA,
        topic: "post-events",
        eventType: "POST_CREATED",
        payload: {},
      },
    ]);
    kafkaProducer.sendMessage.mockRejectedValueOnce(new Error("kafka down"));

    await processor.handleOutboxBatch();
    expect(outboxRepo.update).toHaveBeenCalledWith(
      { id: "e-fail" },
      { processed: false },
    );
  });

  it("skips batch when already running or when lock fails", async () => {
    const { processor, kafkaProducer } = createDeps(
      [
        {
          id: "e1",
          destination: EventDestination.KAFKA,
          topic: "post-events",
          eventType: "POST_CREATED",
          payload: {},
        },
      ],
      0,
    );

    await processor.handleOutboxBatch();
    expect(kafkaProducer.sendMessage).not.toHaveBeenCalled();

    (processor as any).running = true;
    await processor.handleOutboxBatch();
  });
});
