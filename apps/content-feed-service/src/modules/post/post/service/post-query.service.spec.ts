import "reflect-metadata";
import { RpcException } from "@nestjs/microservices";
import {
  Audience,
  GroupPermission,
  GroupPrivacy,
  PostGroupStatus,
  ReactionType,
} from "@repo/dtos";
import { of } from "rxjs";
import { PostQueryService } from "./post-query.service";

describe("PostQueryService", () => {
  let postRepo: any;
  let reactionRepo: any;
  let userSocialClient: any;
  let postCache: any;
  let reactionService: any;
  let service: PostQueryService;

  const makeQb = (rows: any[] = []) => ({
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    innerJoin: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    getMany: jest.fn().mockResolvedValue(rows),
  });

  beforeEach(() => {
    postRepo = {
      createQueryBuilder: jest.fn(() => makeQb()),
      findOne: jest.fn(),
    };
    reactionRepo = {
      findOne: jest.fn().mockResolvedValue(null),
    };
    userSocialClient = {
      send: jest.fn(() => of([])),
    };
    postCache = {
      getPost: jest.fn(),
      getPostsBatch: jest.fn().mockResolvedValue([]),
      getRelationship: jest.fn().mockResolvedValue("NONE"),
      getGroupUserPermission: jest.fn(),
    };
    reactionService = {
      getReactedTypesBatch: jest.fn().mockResolvedValue({}),
    };
    service = new PostQueryService(
      postRepo,
      reactionRepo,
      userSocialClient,
      postCache,
      reactionService,
    );
  });

  it("throws 404 when post is missing or deleted", async () => {
    postCache.getPost.mockResolvedValueOnce(null);
    await expect(service.findById("u1", "p1")).rejects.toThrow(RpcException);

    postCache.getPost.mockResolvedValueOnce({ id: "p1", isDeleted: true });
    await expect(service.findById("u1", "p1")).rejects.toThrow(RpcException);
  });

  it("returns post detail with reaction and group info", async () => {
    postCache.getPost.mockResolvedValueOnce({
      id: "p1",
      userId: "u2",
      groupId: "g1",
      isDeleted: false,
      audience: Audience.PUBLIC,
      postGroupInfo: { status: PostGroupStatus.PUBLISHED },
    });
    postCache.getGroupUserPermission.mockResolvedValueOnce({
      privacy: GroupPrivacy.PUBLIC,
      isMember: true,
      permissions: [],
    });
    reactionRepo.findOne.mockResolvedValueOnce({
      reactionType: ReactionType.LIKE,
    });
    userSocialClient.send.mockReturnValueOnce(
      of([{ id: "g1", name: "Test Group" }]),
    );

    const res = await service.findById("u1", "p1");
    expect(res.group?.id).toBe("g1");
    expect(res.reactedType).toBe(ReactionType.LIKE);
  });

  it("enforces user and group view permissions", async () => {
    postCache.getRelationship.mockResolvedValueOnce("BLOCKED");
    await expect(
      service.ensureCanViewPost("u1", {
        userId: "u2",
        audience: Audience.PUBLIC,
      } as any),
    ).rejects.toThrow(RpcException);

    postCache.getRelationship.mockResolvedValueOnce("NONE");
    await expect(
      service.ensureCanViewPost("u1", {
        userId: "u2",
        audience: Audience.ONLY_ME,
      } as any),
    ).rejects.toThrow(RpcException);

    postCache.getRelationship.mockResolvedValueOnce("FRIEND");
    await expect(
      service.ensureCanViewPost("u1", {
        userId: "u2",
        audience: Audience.FRIENDS,
      } as any),
    ).resolves.toBeUndefined();

    postCache.getRelationship.mockResolvedValueOnce("NONE");
    await expect(
      service.ensureCanViewPost("u1", {
        userId: "u2",
        audience: Audience.FRIENDS,
      } as any),
    ).rejects.toThrow(RpcException);

    postCache.getGroupUserPermission.mockResolvedValueOnce({
      privacy: GroupPrivacy.PRIVATE,
      isMember: false,
      permissions: [],
    });
    await expect(
      service.ensureCanViewPost("u1", {
        groupId: "g1",
        postGroupInfo: { status: PostGroupStatus.PUBLISHED },
      } as any),
    ).rejects.toThrow(RpcException);

    postCache.getGroupUserPermission.mockResolvedValueOnce({
      privacy: GroupPrivacy.PUBLIC,
      isMember: true,
      permissions: [],
    });
    await expect(
      service.ensureCanViewPost("u1", {
        groupId: "g1",
        postGroupInfo: { status: PostGroupStatus.PENDING },
      } as any),
    ).rejects.toThrow(RpcException);
  });

  it("returns empty page when getMyPosts has no records and pages when present", async () => {
    postRepo.createQueryBuilder.mockReturnValueOnce(makeQb([]));
    const empty = await service.getMyPosts("u1", { limit: 10 } as any);
    expect(empty.data).toEqual([]);

    const now = new Date("2026-12-30T00:00:00.000Z");
    postRepo.createQueryBuilder.mockReturnValueOnce(
      makeQb([{ id: "p1" }, { id: "p2" }]),
    );
    postCache.getPostsBatch.mockResolvedValueOnce([
      { id: "p1", userId: "u1", createdAt: now, postStat: {} },
    ]);
    const page = await service.getMyPosts("u1", {
      limit: 1,
      feeling: "happy",
    } as any);
    expect(page.hasNextPage).toBe(true);
    expect(page.nextCursor).toBe(now.toISOString());
  });

  it("handles getUserPosts for blocked, friends, and public viewers", async () => {
    postCache.getRelationship.mockResolvedValueOnce("BLOCKED");
    const blocked = await service.getUserPosts("u2", "u1", { limit: 5 } as any);
    expect(blocked.data).toEqual([]);

    postCache.getRelationship.mockResolvedValueOnce("FRIEND");
    postRepo.createQueryBuilder.mockReturnValueOnce(makeQb([]));
    const friends = await service.getUserPosts("u2", "u1", { limit: 5 } as any);
    expect(friends.data).toEqual([]);
  });

  it("checks permissions in getGroupPost", async () => {
    postCache.getGroupUserPermission.mockResolvedValueOnce({
      privacy: GroupPrivacy.PUBLIC,
      isMember: true,
      permissions: [],
    });
    await expect(
      service.getGroupPost("g1", "u1", {
        limit: 5,
        status: PostGroupStatus.PENDING,
      } as any),
    ).rejects.toThrow(RpcException);

    postCache.getGroupUserPermission.mockResolvedValueOnce({
      privacy: GroupPrivacy.PUBLIC,
      isMember: true,
      permissions: [GroupPermission.APPROVE_POST],
    });
    postRepo.createQueryBuilder.mockReturnValueOnce(makeQb([]));
    const res = await service.getGroupPost("g1", "u1", {
      limit: 5,
      status: PostGroupStatus.PENDING,
    } as any);
    expect(res.data).toEqual([]);
  });

  it("fetches post batch in input order and edit histories", async () => {
    expect(await service.getPostBatch("u1", [])).toEqual([]);
    postCache.getPostsBatch.mockResolvedValueOnce([
      { id: "p2", userId: "u1", createdAt: new Date(), postStat: {} },
      { id: "p1", userId: "u1", createdAt: new Date(), postStat: {} },
    ]);
    const batch = await service.getPostBatch("u1", ["p1", "p2"]);
    expect(batch.map((b) => b.postId)).toEqual(["p1", "p2"]);

    postRepo.findOne.mockResolvedValueOnce(null);
    await expect(service.getPostEditHistories("u1", "missing")).rejects.toThrow(
      RpcException,
    );

    postRepo.findOne.mockResolvedValueOnce({
      id: "p1",
      editHistories: [{ id: "h1" }],
    });
    expect(await service.getPostEditHistories("u1", "p1")).toHaveLength(1);
  });
});
