import "reflect-metadata";
import { PostGroupEventType } from "@repo/dtos";
import { ConsumerController } from "./group-consumer.controller";

describe("ConsumerController", () => {
  it("routes POST_PENDING, POST_APPROVED, POST_REJECTED and unknown events", async () => {
    const consumerService = {
      handlePending: jest.fn().mockResolvedValue(undefined),
      handleApproved: jest.fn().mockResolvedValue(undefined),
      handleRejected: jest.fn().mockResolvedValue(undefined),
    };
    const consumerHelper = {
      handleStateless: jest.fn(async ({ handler }: any) => handler()),
    };
    const controller = new ConsumerController(
      consumerService as any,
      consumerHelper as any,
    );

    const ctx = {
      getTopic: () => "group-events",
      getPartition: () => 0,
      getMessage: () => ({ key: Buffer.from("k1"), offset: "1" }),
    } as any;

    await controller.handlePostEvents(
      {
        type: PostGroupEventType.POST_PENDING,
        payload: { postId: "p1" },
      } as any,
      ctx,
    );
    await controller.handlePostEvents(
      {
        type: PostGroupEventType.POST_APPROVED,
        payload: { postId: "p2" },
      } as any,
      ctx,
    );
    await controller.handlePostEvents(
      {
        type: PostGroupEventType.POST_REJECTED,
        payload: { postId: "p3" },
      } as any,
      ctx,
    );
    await controller.handlePostEvents(
      { type: "UNKNOWN" as any, payload: { postId: "p4" } } as any,
      ctx,
    );

    expect(consumerService.handlePending).toHaveBeenCalledWith({
      postId: "p1",
    });
    expect(consumerService.handleApproved).toHaveBeenCalledWith({
      postId: "p2",
    });
    expect(consumerService.handleRejected).toHaveBeenCalledWith({
      postId: "p3",
    });
  });
});
