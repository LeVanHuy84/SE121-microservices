import "reflect-metadata";
import { PostgresSocialGraphRepository } from "./postgres-social-graph.repository";

describe("PostgresSocialGraphRepository", () => {
  const makePipeline = () => ({
    zadd: jest.fn().mockReturnThis(),
    zrem: jest.fn().mockReturnThis(),
    expire: jest.fn().mockReturnThis(),
    exec: jest.fn().mockResolvedValue([]),
  });

  const makeSelectChain = (rows: any[]) => ({
    from: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    then: (resolve: any, reject: any) =>
      Promise.resolve(rows).then(resolve, reject),
  });

  let db: any;
  let tx: any;
  let outboxService: any;
  let redis: any;
  let pipeline: ReturnType<typeof makePipeline>;
  let repo: PostgresSocialGraphRepository;

  beforeEach(() => {
    pipeline = makePipeline();
    tx = {
      select: jest.fn(),
      insert: jest.fn(() => ({
        values: jest.fn().mockReturnValue({
          onConflictDoUpdate: jest.fn().mockResolvedValue(undefined),
        }),
      })),
      delete: jest.fn(() => ({
        where: jest.fn().mockResolvedValue({ rowCount: 1 }),
      })),
    };
    db = {
      execute: jest.fn().mockResolvedValue({ rows: [] }),
      select: jest.fn(),
      insert: jest.fn(() => ({
        values: jest.fn().mockResolvedValue(undefined),
      })),
      $count: jest.fn().mockResolvedValue(5),
      transaction: jest.fn((cb: any) => cb(tx)),
    };
    outboxService = {
      createRecommendationGraphEvent: jest.fn().mockResolvedValue(undefined),
      createRecommendationGraphDismissedEvent: jest
        .fn()
        .mockResolvedValue(undefined),
      createUserActivityEvent: jest.fn().mockResolvedValue(undefined),
    };
    redis = {
      exists: jest.fn().mockResolvedValue(1),
      zscore: jest.fn().mockResolvedValue("100"),
      zrevrange: jest.fn().mockResolvedValue([]),
      zrevrangebyscore: jest.fn().mockResolvedValue([]),
      zrem: jest.fn().mockResolvedValue(1),
      pipeline: jest.fn(() => pipeline),
    };
    repo = new PostgresSocialGraphRepository(db, outboxService, redis);
  });

  it("returns relationship status from query or defaults to NONE", async () => {
    db.execute.mockResolvedValueOnce({ rows: [{ status: "FRIEND" }] });
    expect(await repo.getRelationshipStatus("u1", "u2")).toEqual({
      status: "FRIEND",
    });

    db.execute.mockResolvedValueOnce({ rows: [] });
    expect(await repo.getRelationshipStatus("u1", "u3")).toEqual({
      status: "NONE",
    });
  });

  it("sends, cancels, and declines friend requests with outbox events", async () => {
    expect(await repo.sendFriendRequest("u1", "u2")).toEqual({ created: true });
    expect(outboxService.createRecommendationGraphEvent).toHaveBeenCalled();

    tx.insert.mockReturnValueOnce({
      values: jest.fn().mockRejectedValueOnce(new Error("duplicate")),
    });
    expect(await repo.sendFriendRequest("u1", "u2")).toEqual({
      created: false,
    });

    expect(await repo.cancelFriendRequest("u1", "u2")).toEqual({
      removed: true,
    });
    expect(await repo.declineFriendRequest("u2", "u1")).toEqual({
      removed: true,
    });

    tx.delete.mockReturnValueOnce({
      where: jest.fn().mockResolvedValueOnce({ rowCount: 0 }),
    });
    expect(await repo.cancelFriendRequest("u1", "u2")).toEqual({
      removed: false,
    });
  });

  it("accepts friend request, updates redis ZSETs, and emits outbox events", async () => {
    tx.select.mockReturnValueOnce(makeSelectChain([]));
    expect(await repo.acceptFriendRequest("u2", "u1")).toBeNull();

    tx.select.mockReturnValueOnce(
      makeSelectChain([
        { recommendationId: "rec-1", recommendationRequestId: "req-1" },
      ]),
    );
    const attr = await repo.acceptFriendRequest("u2", "u1");
    expect(attr).toEqual({
      recommendationId: "rec-1",
      recommendationRequestId: "req-1",
    });
    expect(pipeline.zadd).toHaveBeenCalledTimes(2);
    expect(pipeline.exec).toHaveBeenCalled();
  });

  it("removes friend, blocks, and unblocks user", async () => {
    expect(await repo.removeFriend("u1", "u2")).toEqual({ removed: true });
    expect(await repo.blockUser("u1", "u2")).toEqual({ created: true });
    expect(await repo.unblockUser("u1", "u2")).toEqual({ removed: true });

    tx.delete.mockReturnValueOnce({
      where: jest.fn().mockResolvedValueOnce({ rowCount: 0 }),
    });
    expect(await repo.unblockUser("u1", "u2")).toEqual({ removed: false });
  });

  it("dismisses friend recommendation", async () => {
    await repo.dismissFriendRecommendation("u1", "c1", new Date());
    expect(
      outboxService.createRecommendationGraphDismissedEvent,
    ).toHaveBeenCalled();
  });

  it("rebuilds friends and blocks cache on miss and paginates", async () => {
    redis.exists.mockResolvedValueOnce(0);
    db.select.mockReturnValueOnce(
      makeSelectChain([{ friendId: "f1", since: new Date() }]),
    );
    redis.zrevrange.mockResolvedValueOnce(["f1", "f2"]);
    const friendsPage = await repo.getFriends("u1", { limit: 1 } as any);
    expect(friendsPage.data).toEqual(["f1"]);
    expect(friendsPage.hasNextPage).toBe(true);
    expect(friendsPage.total).toBe(5);

    redis.exists.mockResolvedValueOnce(0);
    db.select.mockReturnValueOnce(makeSelectChain([]));
    redis.zrevrangebyscore.mockResolvedValueOnce(["b1"]);
    const blocksPage = await repo.getBlockedUsers("u1", {
      limit: 5,
      cursor: "b0",
    } as any);
    expect(blocksPage.data).toEqual(["b1"]);
  });

  it("summarizes candidates, gets friend requests, friendIds, and records events", async () => {
    expect(await repo.summarizeCandidates("u1", [])).toEqual([]);
    db.execute.mockResolvedValueOnce({
      rows: [
        {
          id: "c1",
          mutualFriends: 2,
          mutualFriendIds: ["f1"],
          commonGroups: 1,
        },
      ],
    });
    const summary = await repo.summarizeCandidates("u1", ["c1", "c1"]);
    expect(summary).toEqual([
      { id: "c1", mutualFriends: 2, mutualFriendIds: ["f1"], commonGroups: 1 },
    ]);

    db.select.mockReturnValueOnce(makeSelectChain([{ requesterId: "r1" }]));
    expect(
      (await repo.getFriendRequests("u1", { limit: 5 } as any)).data,
    ).toEqual(["r1"]);

    db.select.mockReturnValueOnce(makeSelectChain([{ friendId: "f1" }]));
    expect(await repo.getFriendIds("u1", 10)).toEqual(["f1"]);

    await repo.recordRecommendationEvents([]);
    await repo.recordRecommendationEvents([
      { userId: "u1", candidateId: "c1", eventType: "served" } as any,
    ]);
    expect(db.insert).toHaveBeenCalledTimes(1);
  });
});
