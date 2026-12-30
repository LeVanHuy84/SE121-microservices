import "reflect-metadata";
import * as dtos from "@repo/dtos";
import { KafkaConsumerController } from "./kafka-consumer.controller";

describe("KafkaConsumerController (Media)", () => {
  it("routes DELETE_REQUESTED, CONTENT_ID_ASSIGNED, and unknown events", async () => {
    const mediaConsumer = {
      deleteMedia: jest.fn().mockResolvedValue(undefined),
      assignContentId: jest.fn().mockResolvedValue(undefined),
    };
    const consumerHelper = {
      handleWithTypeOrm: jest.fn(async ({ handler }: any) => handler({})),
    };
    const controller = new KafkaConsumerController(
      mediaConsumer as any,
      consumerHelper as any,
    );
    const ctx = {
      getTopic: () => "media-events",
      getPartition: () => 0,
      getMessage: () => ({ key: Buffer.from("k1"), offset: "1" }),
    } as any;

    await controller.handleMediaEvents(
      {
        type: dtos.MediaEventType.DELETE_REQUESTED,
        payload: { items: [{ publicId: "p1" }], ownerId: "u1" },
      } as any,
      ctx,
    );
    await controller.handleMediaEvents(
      {
        type: dtos.MediaEventType.CONTENT_ID_ASSIGNED,
        payload: {
          contentId: "c1",
          ownerId: "u1",
          items: [{ publicId: "p1" }],
        },
      } as any,
      ctx,
    );
    await controller.handleMediaEvents(
      { type: "UNKNOWN", payload: {} } as any,
      ctx,
    );

    expect(mediaConsumer.deleteMedia).toHaveBeenCalled();
    expect(mediaConsumer.assignContentId).toHaveBeenCalled();
  });
});
