import "reflect-metadata";
import { SnapshotRepository } from "./snapshot.repository";

describe("SnapshotRepository", () => {
  const makeModel = (rows: any[] = []) => {
    const chain = {
      sort: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue(rows),
    };
    return { find: jest.fn().mockReturnValue(chain), chain };
  };

  it("returns cached posts and queries MongoDB for misses", async () => {
    const postModel = makeModel([
      { postId: "p2", emotionFeature: { label: "joy" } },
    ]);
    const shareModel = makeModel([]);
    const cacheLayer = {
      getPostBatch: jest.fn().mockResolvedValue(
        new Map([
          ["p1", { postId: "p1", emotionFeature: { label: "joy" } }],
          ["p3", { postId: "p3", emotionFeature: { label: "sadness" } }],
        ]),
      ),
      setPostBatch: jest.fn().mockResolvedValue(undefined),
      getShareBatch: jest.fn(),
      setShareBatch: jest.fn(),
    };
    const repo = new SnapshotRepository(
      postModel as any,
      shareModel as any,
      cacheLayer as any,
    );

    expect(await repo.findPostsByIds([])).toEqual([]);
    const res = await repo.findPostsByIds(["p1", "p2", "p3"], "joy");
    expect(res).toHaveLength(2);
    expect(cacheLayer.setPostBatch).toHaveBeenCalledWith([
      { postId: "p2", emotionFeature: { label: "joy" } },
    ]);
  });

  it("returns cached shares and queries MongoDB for misses", async () => {
    const postModel = makeModel([]);
    const shareModel = makeModel([{ shareId: "s2" }]);
    const cacheLayer = {
      getPostBatch: jest.fn(),
      setPostBatch: jest.fn(),
      getShareBatch: jest
        .fn()
        .mockResolvedValue(new Map([["s1", { shareId: "s1" }]])),
      setShareBatch: jest.fn().mockResolvedValue(undefined),
    };
    const repo = new SnapshotRepository(
      postModel as any,
      shareModel as any,
      cacheLayer as any,
    );

    expect(await repo.findSharesByIds([])).toEqual([]);
    const res = await repo.findSharesByIds(["s1", "s2"], "joy");
    expect(res).toHaveLength(2);
    expect(cacheLayer.setShareBatch).toHaveBeenCalled();
  });

  it("queries posts for ranking and trending candidates", async () => {
    const postModel = makeModel([{ postId: "p1" }]);
    const shareModel = makeModel([]);
    const repo = new SnapshotRepository(
      postModel as any,
      shareModel as any,
      {} as any,
    );

    expect(await repo.findPostsForRanking([])).toEqual([]);
    expect(await repo.findPostsForRanking(["p1"], "joy")).toHaveLength(1);
    expect(await repo.findTrendingCandidates(50)).toHaveLength(1);
    await repo.findTrendingCandidatesBatch(10, 0);
    expect(postModel.chain.skip).toHaveBeenCalledWith(0);
    expect(postModel.chain.limit).toHaveBeenCalledWith(10);
  });
});
