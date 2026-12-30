import { of } from "rxjs";
import { PostCacheService } from "./post-cache.service";

describe("PostCacheService", () => {
  const makePipeline = () => ({
    setex: jest.fn().mockReturnThis(),
    get: jest.fn().mockReturnThis(),
    del: jest.fn().mockReturnThis(),
    exec: jest.fn().mockResolvedValue([]),
  });

  let postRepo: any;
  let postStatRepo: any;
  let redis: any;
  let pipeline: ReturnType<typeof makePipeline>;
  let groupClient: any;
  let service: PostCacheService;

  beforeEach(() => {
    pipeline = makePipeline();
    postRepo = { findOne: jest.fn(), find: jest.fn() };
    postStatRepo = { findOne: jest.fn(), find: jest.fn() };
    redis = {
      get: jest.fn(),
      mget: jest.fn(),
      setex: jest.fn(),
      expire: jest.fn(),
      pipeline: jest.fn(() => pipeline),
    };
    groupClient = { send: jest.fn() };
    service = new PostCacheService(postRepo, postStatRepo, redis, groupClient);
  });

  it("returns cached post with stat when present in Redis", async () => {
    redis.get
      .mockResolvedValueOnce(JSON.stringify({ id: "p1", content: "hi" }))
      .mockResolvedValueOnce(JSON.stringify({ postId: "p1", likesCount: 5 }));

    const post = await service.getPost("p1");
    expect(redis.expire).toHaveBeenCalledWith("post:p1", 900);
    expect(post?.id).toBe("p1");
    expect(post?.postStat).toEqual({ postId: "p1", likesCount: 5 });
    expect(postRepo.findOne).not.toHaveBeenCalled();
  });

  it("loads post from DB on cache miss and populates Redis", async () => {
    redis.get.mockResolvedValueOnce(null);
    postRepo.findOne.mockResolvedValueOnce({
      id: "p1",
      content: "db",
      postStat: { postId: "p1", likesCount: 2 },
    });

    const post = await service.getPost("p1");
    expect(post?.content).toBe("db");
    expect(pipeline.setex).toHaveBeenCalledTimes(2);
    expect(pipeline.exec).toHaveBeenCalled();
  });

  it("returns null when post does not exist in cache or DB", async () => {
    redis.get.mockResolvedValueOnce(null);
    postRepo.findOne.mockResolvedValueOnce(null);
    expect(await service.getPost("missing")).toBeNull();
  });

  it("gets batch posts combining cache hits, DB misses, and stats", async () => {
    expect(await service.getPostsBatch([])).toEqual([]);

    redis.mget.mockResolvedValueOnce([JSON.stringify({ id: "p1" }), null]);
    postRepo.find.mockResolvedValueOnce([
      { id: "p2", postStat: { postId: "p2", likesCount: 7 } },
    ]);
    pipeline.exec
      .mockResolvedValueOnce([]) // cache dbPosts
      .mockResolvedValueOnce([
        [null, JSON.stringify({ postId: "p1", likesCount: 3 })],
        [null, null],
      ]) // getStatsBatch pipeline.get
      .mockResolvedValueOnce([]); // cache dbStats
    postStatRepo.find.mockResolvedValueOnce([{ postId: "p2", likesCount: 7 }]);

    const posts = await service.getPostsBatch(["p1", "p2"]);
    expect(posts).toHaveLength(2);
    expect(posts[0].postStat).toEqual({ postId: "p1", likesCount: 3 });
    expect(posts[1].postStat).toEqual({ postId: "p2", likesCount: 7 });
  });

  it("removes cache, caches reversed relationship, and proxies group permission", async () => {
    await service.removeCache("p1");
    expect(pipeline.del).toHaveBeenCalledWith("post:p1");
    expect(pipeline.del).toHaveBeenCalledWith("post:p1:stat");

    redis.get.mockResolvedValueOnce(null);
    const rel = await service.getRelationship(
      "u1",
      "u2",
      async () => "BLOCKED",
    );
    expect(rel).toBe("BLOCKED");
    expect(pipeline.setex).toHaveBeenCalledWith(
      "relationship:u1:u2",
      300,
      "BLOCKED",
    );
    expect(pipeline.setex).toHaveBeenCalledWith(
      "relationship:u2:u1",
      300,
      "BLOCKED_BY",
    );

    redis.get.mockResolvedValueOnce("FRIEND");
    expect(await service.getRelationship("u1", "u3", async () => "NONE")).toBe(
      "FRIEND",
    );

    groupClient.send.mockReturnValue(of({ canPost: true }));
    expect(await service.getGroupUserPermission("u1", "g1")).toEqual({
      canPost: true,
    });
  });
});
