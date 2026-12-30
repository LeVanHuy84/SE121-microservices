import "reflect-metadata";
import { FeedEventType } from "@repo/dtos";
import { FeedHydrationService } from "./feed-hydration.service";

describe("FeedHydrationService", () => {
  let feedItemModel: any;
  let snapshotRepo: any;
  let reactionService: any;
  let userClient: any;
  let groupClient: any;
  let service: FeedHydrationService;

  beforeEach(() => {
    feedItemModel = {
      find: jest.fn(() => ({
        lean: jest.fn().mockResolvedValue([]),
      })),
      deleteOne: jest.fn().mockResolvedValue({ deletedCount: 1 }),
    };
    snapshotRepo = {
      findPostsByIds: jest.fn().mockResolvedValue([]),
      findSharesByIds: jest.fn().mockResolvedValue([]),
    };
    reactionService = {
      getReactedTypesBatch: jest.fn().mockResolvedValue({}),
    };
    userClient = {
      getUserInfos: jest.fn().mockResolvedValue({}),
    };
    groupClient = {
      getGroupInfos: jest.fn().mockResolvedValue(new Map()),
    };
    service = new FeedHydrationService(
      feedItemModel,
      snapshotRepo,
      reactionService,
      userClient,
      groupClient,
    );
  });

  it("returns empty array for empty hydratePostPage input", async () => {
    expect(await service.hydratePostPage([], "u1")).toEqual([]);
  });

  it("hydrates post page preserving order and enriching users, groups, and reactions", async () => {
    snapshotRepo.findPostsByIds.mockResolvedValueOnce([
      {
        postId: "p2",
        userId: "u2",
        groupId: "g1",
        createdAt: new Date(),
        media: [],
      },
      { postId: "p1", userId: "u1", createdAt: new Date(), media: [] },
    ]);
    reactionService.getReactedTypesBatch.mockResolvedValueOnce({ p1: "LIKE" });
    userClient.getUserInfos.mockResolvedValueOnce({
      u1: { id: "u1", firstName: "A" },
      u2: { id: "u2", firstName: "B" },
    });
    groupClient.getGroupInfos.mockResolvedValueOnce(
      new Map([["g1", { id: "g1", name: "G1" }]]),
    );

    const items = await service.hydratePostPage(["p1", "p2", "missing"], "u1");
    expect(items.map((i) => i.id)).toEqual(["p1", "p2"]);
    expect(items[0].type).toBe(FeedEventType.POST);
    expect(items[1].type).toBe(FeedEventType.POST);
  });

  it("returns empty array for empty hydrateFeedItemPage input", async () => {
    expect(await service.hydrateFeedItemPage("u1", [])).toEqual([]);
  });

  it("hydrates preloaded POST and SHARE feed items and cleans up orphan items", async () => {
    const preloaded: any[] = [
      { _id: "i1", postId: "p1", eventType: FeedEventType.POST },
      { _id: "i2", postId: "p1", refId: "s1", eventType: FeedEventType.SHARE },
      { _id: "i3", postId: "missing-post", eventType: FeedEventType.POST },
      {
        _id: "i4",
        postId: "p1",
        refId: "missing-share",
        eventType: FeedEventType.SHARE,
      },
    ];
    snapshotRepo.findPostsByIds.mockResolvedValueOnce([
      {
        postId: "p1",
        userId: "u1",
        groupId: "g1",
        createdAt: new Date(),
        media: [],
      },
    ]);
    snapshotRepo.findSharesByIds.mockResolvedValueOnce([
      { shareId: "s1", postId: "p1", userId: "u2", createdAt: new Date() },
    ]);
    userClient.getUserInfos.mockResolvedValueOnce({
      u1: { id: "u1", firstName: "A" },
      u2: { id: "u2", firstName: "B" },
    });
    groupClient.getGroupInfos.mockResolvedValueOnce(
      new Map([["g1", { id: "g1", name: "G1" }]]),
    );

    const res = await service.hydrateFeedItemPage(
      "u1",
      ["i1", "i2", "i3", "i4"],
      preloaded,
    );
    expect(res.map((r) => r.id)).toEqual(["i1", "i2"]);
    expect(res[0].type).toBe(FeedEventType.POST);
    expect(res[1].type).toBe(FeedEventType.SHARE);
    expect(feedItemModel.deleteOne).toHaveBeenCalledTimes(2);
  });

  it("falls back to DB query when preloaded items are missing", async () => {
    feedItemModel.find.mockReturnValueOnce({
      lean: jest.fn().mockResolvedValueOnce([]),
    });
    const res = await service.hydrateFeedItemPage("u1", ["i1"], []);
    expect(res).toEqual([]);
    expect(feedItemModel.find).toHaveBeenCalled();
  });
});
