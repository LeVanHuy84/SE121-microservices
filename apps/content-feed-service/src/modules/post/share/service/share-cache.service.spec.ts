import { ShareCacheService } from "./share-cache.service";

describe("ShareCacheService", () => {
  const makePipeline = () => ({
    setex: jest.fn().mockReturnThis(),
    get: jest.fn().mockReturnThis(),
    del: jest.fn().mockReturnThis(),
    exec: jest.fn().mockResolvedValue([]),
  });

  let redis: any;
  let pipeline: ReturnType<typeof makePipeline>;
  let shareRepo: any;
  let shareStatRepo: any;
  let service: ShareCacheService;

  beforeEach(() => {
    pipeline = makePipeline();
    redis = {
      get: jest.fn(),
      mget: jest.fn(),
      setex: jest.fn(),
      expire: jest.fn(),
      pipeline: jest.fn(() => pipeline),
    };
    shareRepo = { findOne: jest.fn(), find: jest.fn() };
    shareStatRepo = { findOne: jest.fn(), find: jest.fn() };
    service = new ShareCacheService(redis, shareRepo, shareStatRepo);
  });

  it("returns cached share with stat on hit", async () => {
    redis.get
      .mockResolvedValueOnce(JSON.stringify({ id: "s1" }))
      .mockResolvedValueOnce(JSON.stringify({ shareId: "s1", reactions: 4 }));

    const share = await service.getShare("s1");
    expect(redis.expire).toHaveBeenCalledWith("share:s1", 3600);
    expect(share?.shareStat).toEqual({ shareId: "s1", reactions: 4 });
  });

  it("loads share from DB on miss and returns null when missing", async () => {
    redis.get.mockResolvedValueOnce(null);
    shareRepo.findOne.mockResolvedValueOnce({
      id: "s1",
      shareStat: { shareId: "s1", reactions: 1 },
    });

    const share = await service.getShare("s1");
    expect(share?.id).toBe("s1");
    expect(pipeline.setex).toHaveBeenCalledTimes(2);

    redis.get.mockResolvedValueOnce(null);
    shareRepo.findOne.mockResolvedValueOnce(null);
    expect(await service.getShare("missing")).toBeNull();
  });

  it("gets shares batch preserving input order", async () => {
    expect(await service.getSharesBatch([])).toEqual([]);

    redis.mget.mockResolvedValueOnce([null, JSON.stringify({ id: "s2" })]);
    shareRepo.find.mockResolvedValueOnce([
      { id: "s1", shareStat: { shareId: "s1", reactions: 2 } },
    ]);
    pipeline.exec
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        [null, null],
        [null, JSON.stringify({ shareId: "s2", reactions: 5 })],
      ])
      .mockResolvedValueOnce([]);
    shareStatRepo.find.mockResolvedValueOnce([{ shareId: "s1", reactions: 2 }]);

    const result = await service.getSharesBatch(["s1", "s2"]);
    expect(result.map((s) => s.id)).toEqual(["s1", "s2"]);
    expect(result[0].shareStat).toEqual({ shareId: "s1", reactions: 2 });
    expect(result[1].shareStat).toEqual({ shareId: "s2", reactions: 5 });
  });

  it("removes cache and caches reversed relationship", async () => {
    await service.removeCache("s1");
    expect(pipeline.del).toHaveBeenCalledWith("share:s1");
    expect(pipeline.del).toHaveBeenCalledWith("share:s1:stat");

    redis.get.mockResolvedValueOnce(null);
    const rel = await service.getRelationship(
      "u1",
      "u2",
      async () => "BLOCKED_BY",
    );
    expect(rel).toBe("BLOCKED_BY");
    expect(pipeline.setex).toHaveBeenCalledWith(
      "relationship:u2:u1",
      300,
      "BLOCKED",
    );
  });
});
