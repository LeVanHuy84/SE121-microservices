import "reflect-metadata";
import { Audience } from "@repo/dtos";
import { IngestionPostService } from "./ingestion-post.service";

describe("IngestionPostService", () => {
  const makePipeline = () => ({
    zrem: jest.fn().mockReturnThis(),
    del: jest.fn().mockReturnThis(),
    exec: jest.fn().mockResolvedValue([]),
  });

  let postModel: any;
  let shareModel: any;
  let distributionService: any;
  let redis: any;
  let pipeline: ReturnType<typeof makePipeline>;
  let cacheLayer: any;
  let service: IngestionPostService;

  beforeEach(() => {
    pipeline = makePipeline();
    postModel = {
      findOne: jest.fn().mockResolvedValue(null),
      insertMany: jest
        .fn()
        .mockResolvedValue([
          { _id: "mongo-1", postId: "p1", userId: "u1", groupId: null },
        ]),
      updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
      findOneAndDelete: jest.fn().mockResolvedValue({ postId: "p1" }),
    };
    shareModel = {
      find: jest.fn(() => ({
        lean: jest.fn().mockResolvedValue([{ shareId: "s1" }]),
      })),
      deleteMany: jest.fn().mockResolvedValue({ deletedCount: 1 }),
    };
    distributionService = {
      distributeCreated: jest.fn().mockResolvedValue(undefined),
      distributeRemoved: jest.fn().mockResolvedValue(undefined),
    };
    redis = {
      hset: jest.fn().mockResolvedValue(1),
      expire: jest.fn().mockResolvedValue(1),
      zadd: jest.fn().mockResolvedValue(1),
      pipeline: jest.fn(() => pipeline),
    };
    cacheLayer = {
      delPost: jest.fn().mockResolvedValue(undefined),
      delShareBatch: jest.fn().mockResolvedValue(undefined),
    };
    service = new IngestionPostService(
      postModel,
      shareModel,
      distributionService,
      redis,
      cacheLayer,
    );
  });

  it("ignores created event without postId or when duplicate already exists", async () => {
    await service.handleCreated({} as any);
    expect(postModel.insertMany).not.toHaveBeenCalled();

    postModel.findOne.mockResolvedValueOnce({ postId: "p1" });
    await service.handleCreated({ postId: "p1", createdAt: new Date() } as any);
    expect(postModel.insertMany).not.toHaveBeenCalled();
  });

  it("inserts snapshot, seeds trending redis keys, and distributes created post", async () => {
    await service.handleCreated({
      postId: "p1",
      userId: "u1",
      audience: Audience.PUBLIC,
      createdAt: "2026-12-30T00:00:00.000Z",
    } as any);

    expect(postModel.insertMany).toHaveBeenCalled();
    expect(redis.hset).toHaveBeenCalledWith("post:meta:p1", expect.any(Object));
    expect(redis.zadd).toHaveBeenCalledWith("post:score", 1, "p1");
    expect(redis.zadd).toHaveBeenCalledWith(
      "post:fresh",
      expect.any(Number),
      "p1",
    );
    expect(distributionService.distributeCreated).toHaveBeenCalled();
  });

  it("updates post snapshot and invalidates cache", async () => {
    await service.handleUpdated({ postId: "p1" } as any);
    expect(postModel.updateOne).not.toHaveBeenCalled();

    await service.handleUpdated({
      postId: "p1",
      content: "updated",
      audience: Audience.FRIENDS,
    } as any);
    expect(postModel.updateOne).toHaveBeenCalledWith(
      { postId: "p1" },
      { $set: { content: "updated", audience: Audience.FRIENDS } },
      { session: undefined },
    );
    expect(cacheLayer.delPost).toHaveBeenCalledWith("p1");
  });

  it("removes post snapshot, related shares, redis keys, and distributes removal", async () => {
    await service.handleRemoved({} as any);
    expect(postModel.findOneAndDelete).not.toHaveBeenCalled();

    await service.handleRemoved({ postId: "p1" } as any);
    expect(cacheLayer.delShareBatch).toHaveBeenCalledWith(["s1"]);
    expect(shareModel.deleteMany).toHaveBeenCalled();
    expect(pipeline.zrem).toHaveBeenCalledWith("post:score", "p1");
    expect(cacheLayer.delPost).toHaveBeenCalledWith("p1");
    expect(distributionService.distributeRemoved).toHaveBeenCalledWith(
      "p1",
      undefined,
    );
  });
});
