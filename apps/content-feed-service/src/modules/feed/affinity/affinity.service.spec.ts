import "reflect-metadata";
import { AffinityService } from "./affinity.service";
import { VIEW_THRESHOLDS } from "./affinity.constants";

describe("AffinityService", () => {
  const createMockRedis = () => {
    const pipeline = {
      zincrby: jest.fn().mockReturnThis(),
      expire: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([]),
    };
    const redis = {
      pipeline: jest.fn().mockReturnValue(pipeline),
      zrevrange: jest.fn().mockResolvedValue([]),
    };
    return { redis, pipeline };
  };

  it("updates affinity for single interaction and ignores unknown type", async () => {
    const { redis, pipeline } = createMockRedis();
    const service = new AffinityService(redis as any);

    await service.updateAffinity({
      userId: "u1",
      category: "tech",
      authorId: "a1",
      type: "unknown" as any,
    });
    expect(redis.pipeline).not.toHaveBeenCalled();

    await service.updateAffinity({
      userId: "u1",
      category: "tech",
      authorId: "a1",
      type: "view",
    });
    expect(pipeline.zincrby).toHaveBeenCalledTimes(2);
    expect(pipeline.expire).toHaveBeenCalledTimes(2);
    expect(pipeline.exec).toHaveBeenCalled();
  });

  it("processes view batches respecting MIN and LONG thresholds", async () => {
    const { redis, pipeline } = createMockRedis();
    const service = new AffinityService(redis as any);

    await service.updateFromViewBatch([]);
    expect(redis.pipeline).not.toHaveBeenCalled();

    await service.updateFromViewBatch([
      {
        userId: "u1",
        category: "c1",
        authorId: "a1",
        viewMs: VIEW_THRESHOLDS.MIN - 1,
      },
      {
        userId: "u1",
        category: "c1",
        authorId: "a1",
        viewMs: VIEW_THRESHOLDS.MIN + 10,
      },
      {
        userId: "u1",
        category: "c2",
        authorId: "a2",
        viewMs: VIEW_THRESHOLDS.LONG + 10,
      },
    ]);
    expect(pipeline.zincrby).toHaveBeenCalledTimes(4);
    expect(pipeline.exec).toHaveBeenCalled();
  });

  it("normalizes affinity zsets and calculates smoothed affinity score", async () => {
    const { redis } = createMockRedis();
    redis.zrevrange
      .mockResolvedValueOnce(["tech", "10", "health", "5"])
      .mockResolvedValueOnce(["a1", "0"]);
    const service = new AffinityService(redis as any);

    const aff = await service.getAffinity("u1");
    expect(aff.category.tech).toBeCloseTo(0.5);
    expect(aff.category.health).toBeCloseTo(5 / 15);
    expect(aff.author).toEqual({});

    const score = service.calcAffinityScore(aff, {
      category: "tech",
      authorId: "a1",
    });
    expect(score).toBeGreaterThan(0);
    expect(score).toBeLessThanOrEqual(1);
  });
});
