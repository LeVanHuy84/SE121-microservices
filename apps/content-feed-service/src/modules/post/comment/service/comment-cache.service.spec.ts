import "reflect-metadata";
import { CommentCacheService } from "./comment-cache.service";

describe("CommentCacheService", () => {
  it("gets, sets, batches, and invalidates cached comments and lists", async () => {
    const pipeline = {
      set: jest.fn().mockReturnThis(),
      del: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([]),
    };
    const redis = {
      get: jest
        .fn()
        .mockResolvedValueOnce(JSON.stringify({ id: "c1" }))
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(JSON.stringify([{ id: "c1" }])),
      set: jest.fn().mockResolvedValue("OK"),
      mget: jest
        .fn()
        .mockResolvedValueOnce([JSON.stringify({ id: "c1" }), null]),
      pipeline: jest.fn().mockReturnValue(pipeline),
    };
    const repo = {
      find: jest.fn().mockResolvedValue([{ id: "c2" }]),
    };
    const service = new CommentCacheService(redis as any);

    expect(await service.getCachedComment("c1")).toEqual({ id: "c1" });
    expect(await service.getCachedComment("c2")).toBeNull();
    await service.setCachedComment({ id: "c1" } as any);

    expect(await service.getCachedCommentsBatch([], repo as any)).toEqual([]);
    const batch = await service.getCachedCommentsBatch(
      ["c1", "c2"],
      repo as any,
    );
    expect(batch).toEqual([{ id: "c1" }, { id: "c2" }]);

    expect(await service.getCachedCommentList("p1", null)).toEqual([
      { id: "c1" },
    ]);
    await service.setCachedCommentList(
      [{ id: "c1" }] as any,
      undefined,
      "parent-1",
    );
    await service.invalidateComment("c1", "p1", null);
    expect(pipeline.del).toHaveBeenCalledTimes(2);
  });
});
