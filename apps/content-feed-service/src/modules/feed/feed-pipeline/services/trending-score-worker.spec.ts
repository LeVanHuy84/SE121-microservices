import "reflect-metadata";
import { TrendingWorker } from "./trending-score-worker";

describe("TrendingWorker", () => {
  const makePipeline = () => ({
    hgetall: jest.fn().mockReturnThis(),
    zadd: jest.fn().mockReturnThis(),
    zrem: jest.fn().mockReturnThis(),
    del: jest.fn().mockReturnThis(),
    expire: jest.fn().mockReturnThis(),
    exec: jest.fn().mockResolvedValue([]),
  });

  let redis: any;
  let pipeline: ReturnType<typeof makePipeline>;
  let worker: TrendingWorker;

  beforeEach(() => {
    pipeline = makePipeline();
    redis = {
      spop: jest.fn(),
      zrangebyscore: jest.fn(),
      zrevrange: jest.fn(),
      zremrangebyscore: jest.fn(),
      pipeline: jest.fn(() => pipeline),
    };
    worker = new TrendingWorker(redis);
  });

  it("skips handleDirty when no dirty posts exist", async () => {
    redis.spop.mockResolvedValueOnce([]);
    await worker.handleDirty();
    expect(redis.pipeline).not.toHaveBeenCalled();
  });

  it("recomputes dirty post scores with toxicity discount and emotion index", async () => {
    const now = Date.now();
    redis.spop.mockResolvedValueOnce(["p1", "p2"]);
    pipeline.exec
      .mockResolvedValueOnce([
        [null, { createdAt: String(now - 3600_000) }],
        [null, { reactions: "10", comments: "5", shares: "2" }],
        [
          null,
          { primaryEmotion: "joy", scores: JSON.stringify({ anger: 0.1 }) },
        ],
        [null, {}], // p2 missing createdAt -> skipped
        [null, {}],
        [null, {}],
      ])
      .mockResolvedValueOnce([]);

    await worker.handleDirty();
    expect(pipeline.zadd).toHaveBeenCalledWith(
      "post:score",
      expect.any(Number),
      "p1",
    );
    expect(pipeline.zadd).toHaveBeenCalledWith(
      "post:emotion:joy:score",
      expect.any(Number),
      "p1",
    );
    expect(pipeline.zadd).not.toHaveBeenCalledWith(
      "post:score",
      expect.any(Number),
      "p2",
    );
  });

  it("runs handleFresh and handleTop workers", async () => {
    const now = Date.now();
    redis.zrangebyscore.mockResolvedValueOnce(["p1"]);
    pipeline.exec
      .mockResolvedValueOnce([
        [null, { createdAt: String(now) }],
        [null, { reactions: "2" }],
        [null, { scores: "{invalid-json" }],
      ])
      .mockResolvedValueOnce([]);
    await worker.handleFresh();
    expect(pipeline.zadd).toHaveBeenCalledWith(
      "post:score",
      expect.any(Number),
      "p1",
    );

    redis.zrevrange.mockResolvedValueOnce([]);
    await worker.handleTop();
    expect(redis.zrevrange).toHaveBeenCalledWith("post:score", 0, 50);
  });

  it("cleans up expired fresh posts and old posts in batches", async () => {
    await worker.cleanupFresh();
    expect(redis.zremrangebyscore).toHaveBeenCalledWith(
      "post:fresh",
      0,
      expect.any(Number),
    );

    redis.zrangebyscore
      .mockResolvedValueOnce(["old-1"])
      .mockResolvedValueOnce([]);
    await worker.cleanupOldPosts();
    expect(pipeline.zrem).toHaveBeenCalledWith("post:score", "old-1");
    expect(pipeline.del).toHaveBeenCalledWith("post:meta:old-1");
  });
});
