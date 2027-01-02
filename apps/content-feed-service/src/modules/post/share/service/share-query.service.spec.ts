import "reflect-metadata";
import { RpcException } from "@nestjs/microservices";
import { Audience, ReactionType } from "@repo/dtos";
import { of } from "rxjs";
import { ShareQueryService } from "./share-query.service";

describe("ShareQueryService", () => {
  let userSocialClient: any;
  let shareRepo: any;
  let reactionRepo: any;
  let shareCache: any;
  let reactionService: any;
  let service: ShareQueryService;

  const makeQb = (rows: any[] = []) => ({
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    getMany: jest.fn().mockResolvedValue(rows),
  });

  beforeEach(() => {
    userSocialClient = { send: jest.fn(() => of([])) };
    shareRepo = { createQueryBuilder: jest.fn(() => makeQb()) };
    reactionRepo = { findOne: jest.fn().mockResolvedValue(null) };
    shareCache = {
      getShare: jest.fn(),
      getSharesBatch: jest.fn().mockResolvedValue([]),
      getRelationship: jest.fn().mockResolvedValue("NONE"),
    };
    reactionService = { getReactedTypesBatch: jest.fn().mockResolvedValue({}) };
    service = new ShareQueryService(
      userSocialClient,
      shareRepo,
      reactionRepo,
      shareCache,
      reactionService,
    );
  });

  it("throws 404 when share is missing or deleted", async () => {
    shareCache.getShare.mockResolvedValueOnce(null);
    await expect(service.findById("u1", "s1")).rejects.toThrow(RpcException);

    shareCache.getShare.mockResolvedValueOnce({ id: "s1", isDeleted: true });
    await expect(service.findById("u1", "s1")).rejects.toThrow(RpcException);
  });

  it("returns share detail with reaction and group info", async () => {
    shareCache.getShare.mockResolvedValueOnce({
      id: "s1",
      userId: "u1",
      audience: Audience.PUBLIC,
      isDeleted: false,
      post: { id: "p1", groupId: "g1" },
    });
    reactionRepo.findOne.mockResolvedValueOnce({
      reactionType: ReactionType.LOVE,
    });
    userSocialClient.send.mockReturnValueOnce(of([{ id: "g1", name: "G1" }]));

    const res = await service.findById("u1", "s1");
    expect(res.reactedType).toBe(ReactionType.LOVE);
    expect(res.post.group?.id).toBe("g1");
  });

  it("enforces blocked, private, and friends-only visibility on findById", async () => {
    shareCache.getShare.mockResolvedValueOnce({
      id: "s1",
      userId: "u2",
      audience: Audience.PUBLIC,
      post: {},
    });
    shareCache.getRelationship.mockResolvedValueOnce("BLOCKED");
    await expect(service.findById("u1", "s1")).rejects.toThrow(RpcException);

    shareCache.getShare.mockResolvedValueOnce({
      id: "s1",
      userId: "u2",
      audience: Audience.FRIENDS,
      post: {},
    });
    shareCache.getRelationship.mockResolvedValueOnce("FRIEND");
    await expect(service.findById("u1", "s1")).resolves.toMatchObject({
      id: "s1",
    });

    shareCache.getShare.mockResolvedValueOnce({
      id: "s1",
      userId: "u2",
      audience: Audience.ONLY_ME,
      post: {},
    });
    shareCache.getRelationship.mockResolvedValueOnce("NONE");
    await expect(service.findById("u1", "s1")).rejects.toThrow(RpcException);
  });

  it("pages getMyShares, getUserShares, and findSharesByPostId", async () => {
    const now = new Date("2026-12-30T00:00:00.000Z");
    shareRepo.createQueryBuilder.mockReturnValueOnce(
      makeQb([{ id: "s1" }, { id: "s2" }]),
    );
    shareCache.getSharesBatch.mockResolvedValueOnce([
      {
        id: "s1",
        userId: "u1",
        createdAt: now,
        post: { id: "p1" },
        shareStat: {},
      },
    ]);
    const myShares = await service.getMyShares("u1", { limit: 1 } as any);
    expect(myShares.hasNextPage).toBe(true);
    expect(myShares.nextCursor).toBe(now.toISOString());

    shareCache.getRelationship.mockResolvedValueOnce("BLOCKED_BY");
    expect(
      (await service.getUserShares("u2", "u1", { limit: 5 } as any)).data,
    ).toEqual([]);

    shareCache.getRelationship.mockResolvedValueOnce("FRIEND");
    shareRepo.createQueryBuilder.mockReturnValueOnce(makeQb([]));
    shareCache.getSharesBatch.mockResolvedValueOnce([]);
    expect(
      (await service.getUserShares("u2", "u1", { limit: 5 } as any)).data,
    ).toEqual([]);

    shareRepo.createQueryBuilder.mockReturnValueOnce(makeQb([]));
    shareCache.getSharesBatch.mockResolvedValueOnce([]);
    expect(
      (await service.findSharesByPostId("u1", "p1", { limit: 5 } as any)).data,
    ).toEqual([]);
  });

  it("returns empty map when getReactedTypesBatch receives empty shareIds", async () => {
    expect((await service.getReactedTypesBatch("u1", [])).size).toBe(0);
  });
});
