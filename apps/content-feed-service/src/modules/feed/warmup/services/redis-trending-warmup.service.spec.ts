import "reflect-metadata";
import { RedisTrendingWarmupService } from "./redis-trending-warmup.service";

describe("RedisTrendingWarmupService", () => {
  const makePipeline = () => ({
    zadd: jest.fn().mockReturnThis(),
    hset: jest.fn().mockReturnThis(),
    expire: jest.fn().mockReturnThis(),
    exec: jest.fn().mockResolvedValue([]),
  });

  let redis: any;
  let pipeline: ReturnType<typeof makePipeline>;
  let snapshotRepo: any;
  let service: RedisTrendingWarmupService;

  beforeEach(() => {
    pipeline = makePipeline();
    redis = {
      zcard: jest.fn(),
      setnx: jest.fn(),
      expire: jest.fn().mockResolvedValue(1),
      del: jest.fn().mockResolvedValue(1),
      pipeline: jest.fn(() => pipeline),
    };
    snapshotRepo = {
      findTrendingCandidatesBatch: jest.fn(),
    };
    service = new RedisTrendingWarmupService(redis, snapshotRepo);
  });

  it("skips warmup when trending index already exists", async () => {
    redis.zcard.mockResolvedValueOnce(10);
    await service.ensureTrendingIndex();
    expect(redis.setnx).not.toHaveBeenCalled();
  });

  it("skips warmup when lock is already held", async () => {
    redis.zcard.mockResolvedValueOnce(0);
    redis.setnx.mockResolvedValueOnce(0);
    await service.ensureTrendingIndex();
    expect(snapshotRepo.findTrendingCandidatesBatch).not.toHaveBeenCalled();
  });

  it("rebuilds trending index from candidate batches and releases lock", async () => {
    redis.zcard.mockResolvedValueOnce(0).mockResolvedValueOnce(0);
    redis.setnx.mockResolvedValueOnce(1);
    snapshotRepo.findTrendingCandidatesBatch
      .mockResolvedValueOnce([
        {
          postId: "p1",
          userId: "u1",
          postCreatedAt: new Date("2026-12-30T00:00:00.000Z"),
          stats: { likes: 5, reactions: 5, comments: 2, shares: 1 },
          emotionFeature: {
            label: "JOY",
            scores: { joy: 0.9 },
            confidence: 0.9,
          },
        },
        {}, // missing postId -> skipped
      ])
      .mockResolvedValueOnce([]);

    await service.ensureTrendingIndex();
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
    expect(pipeline.exec).toHaveBeenCalled();
    expect(redis.del).toHaveBeenCalledWith("lock:trending-rebuild");
  });

  it("releases lock even when double-check finds index already rebuilt", async () => {
    redis.zcard.mockResolvedValueOnce(0).mockResolvedValueOnce(5);
    redis.setnx.mockResolvedValueOnce(1);
    await service.ensureTrendingIndex();
    expect(snapshotRepo.findTrendingCandidatesBatch).not.toHaveBeenCalled();
    expect(redis.del).toHaveBeenCalledWith("lock:trending-rebuild");
  });
});
