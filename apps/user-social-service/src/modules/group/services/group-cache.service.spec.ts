import "reflect-metadata";
import { GroupCacheService } from "./group-cache.service";

describe("GroupCacheService", () => {
  const makePipeline = () => ({
    set: jest.fn().mockReturnThis(),
    exec: jest.fn().mockResolvedValue([]),
  });

  let redis: any;
  let pipeline: ReturnType<typeof makePipeline>;
  let service: GroupCacheService;

  beforeEach(() => {
    pipeline = makePipeline();
    redis = {
      get: jest.fn(),
      set: jest.fn().mockResolvedValue("OK"),
      del: jest.fn().mockResolvedValue(1),
      mget: jest.fn(),
      pipeline: jest.fn(() => pipeline),
    };
    service = new GroupCacheService(redis);
  });

  it("gets, sets, sets NOT_FOUND, and deletes single group cache", async () => {
    redis.get
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce("NOT_FOUND")
      .mockResolvedValueOnce(JSON.stringify({ id: "g1", name: "Test" }));

    expect(await service.get("g1")).toBeNull();
    expect(await service.get("g1")).toBe("NOT_FOUND");
    expect(await service.get("g1")).toEqual({ id: "g1", name: "Test" });

    await service.set("g1", { id: "g1", name: "Test" } as any);
    expect(redis.set).toHaveBeenCalledWith(
      "group:g1",
      JSON.stringify({ id: "g1", name: "Test" }),
      "EX",
      120,
    );

    await service.setNotFound("g1");
    expect(redis.set).toHaveBeenCalledWith("group:g1", "NOT_FOUND", "EX", 60);

    await service.del("g1");
    expect(redis.del).toHaveBeenCalledWith("group:g1");
  });

  it("handles batch get, setBatch, and setNotFoundBatch", async () => {
    redis.mget.mockResolvedValueOnce([
      JSON.stringify({ id: "g1", name: "One" }),
      "NOT_FOUND",
      null,
    ]);
    const map = await service.getBatch(["g1", "g2", "g3"]);
    expect(map.get("g1")).toEqual({ id: "g1", name: "One" });
    expect(map.get("g2")).toBe("NOT_FOUND");
    expect(map.has("g3")).toBe(false);

    await service.setBatch([]);
    await service.setNotFoundBatch([]);
    expect(redis.pipeline).not.toHaveBeenCalled();

    await service.setBatch([{ id: "g1", name: "One" } as any]);
    await service.setNotFoundBatch(["g2"]);
    expect(pipeline.exec).toHaveBeenCalledTimes(2);
  });
});
