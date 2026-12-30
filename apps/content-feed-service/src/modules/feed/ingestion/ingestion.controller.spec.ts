import "reflect-metadata";
import { PostEventType, ShareEventType, TestEventType } from "@repo/dtos";
import { IngestionController } from "./ingestion.controller";

describe("IngestionController", () => {
  let ingestionPost: any;
  let ingestionShare: any;
  let ingestionStats: any;
  let consumerHelper: any;
  let controller: IngestionController;

  const makeCtx = (topic: string, key?: string) => ({
    getTopic: () => topic,
    getPartition: () => 0,
    getMessage: () => ({
      key: key ? Buffer.from(key) : undefined,
      offset: "1",
    }),
  });

  beforeEach(() => {
    ingestionPost = {
      handleCreated: jest.fn().mockResolvedValue(undefined),
      handleUpdated: jest.fn().mockResolvedValue(undefined),
      handleRemoved: jest.fn().mockResolvedValue(undefined),
    };
    ingestionShare = {
      handleCreated: jest.fn().mockResolvedValue(undefined),
      handleUpdated: jest.fn().mockResolvedValue(undefined),
      handleRemoved: jest.fn().mockResolvedValue(undefined),
    };
    ingestionStats = {
      processStatsBatch: jest.fn().mockResolvedValue(undefined),
    };
    consumerHelper = {
      handle: jest.fn(async ({ handler }: any) => handler({})),
    };
    controller = new IngestionController(
      ingestionPost,
      ingestionShare,
      ingestionStats,
      consumerHelper,
    );
  });

  it("routes post CREATED, UPDATED, and REMOVED events", async () => {
    await controller.handlePostEvents(
      { type: PostEventType.CREATED, payload: { postId: "p1" } } as any,
      makeCtx("post-events", "k1") as any,
    );
    await controller.handlePostEvents(
      { type: PostEventType.UPDATED, payload: { postId: "p1" } } as any,
      makeCtx("post-events") as any,
    );
    await controller.handlePostEvents(
      { type: PostEventType.REMOVED, payload: { postId: "p1" } } as any,
      makeCtx("post-events") as any,
    );
    expect(ingestionPost.handleCreated).toHaveBeenCalled();
    expect(ingestionPost.handleUpdated).toHaveBeenCalled();
    expect(ingestionPost.handleRemoved).toHaveBeenCalled();
  });

  it("routes share CREATED, UPDATED, and REMOVED events", async () => {
    await controller.handleShareEvents(
      { type: ShareEventType.CREATED, payload: {} } as any,
      makeCtx("share-events") as any,
    );
    await controller.handleShareEvents(
      { type: ShareEventType.UPDATED, payload: {} } as any,
      makeCtx("share-events") as any,
    );
    await controller.handleShareEvents(
      { type: ShareEventType.REMOVED, payload: {} } as any,
      makeCtx("share-events") as any,
    );
    expect(ingestionShare.handleCreated).toHaveBeenCalled();
    expect(ingestionShare.handleUpdated).toHaveBeenCalled();
    expect(ingestionShare.handleRemoved).toHaveBeenCalled();
  });

  it("routes stats batch events", async () => {
    await controller.handleStatsEvents(
      { payload: [{ postId: "p1" }] } as any,
      makeCtx("stats-events") as any,
    );
    expect(ingestionStats.processStatsBatch).toHaveBeenCalled();
  });

  it("handles test fault events including simulated failure", async () => {
    await controller.handleTestFault(
      { eventId: "e1", type: TestEventType.CRASH_BEFORE } as any,
      makeCtx("test-fault") as any,
    );
    await expect(
      controller.handleTestFault(
        { eventId: "e2", type: TestEventType.FAIL } as any,
        makeCtx("test-fault") as any,
      ),
    ).rejects.toThrow("Simulated failure for retry + DLQ");
  });
});
