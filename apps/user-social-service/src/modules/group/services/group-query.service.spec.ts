import "reflect-metadata";
import { RpcException } from "@nestjs/microservices";
import {
  GroupMemberStatus,
  GroupRole,
  GroupStatus,
  MembershipStatus,
} from "@repo/dtos";
import { GroupQueryService } from "./group-query.service";

const VALID_UUID = "123e4567-e89b-12d3-a456-426614174000";

describe("GroupQueryService", () => {
  let db: any;
  let groupCacheService: any;
  let friendshipService: any;
  let userService: any;
  let recommendationClient: any;
  let service: GroupQueryService;

  const makeSelectChain = (rows: any[]) => ({
    from: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    then: (resolve: any, reject: any) =>
      Promise.resolve(rows).then(resolve, reject),
  });

  beforeEach(() => {
    db = { select: jest.fn() };
    groupCacheService = {
      get: jest.fn(),
      set: jest.fn().mockResolvedValue(undefined),
      setNotFound: jest.fn().mockResolvedValue(undefined),
    };
    friendshipService = {
      getFriendIds: jest.fn().mockResolvedValue([]),
    };
    userService = {
      getBaseUsersBatch: jest.fn().mockResolvedValue({}),
    };
    recommendationClient = {
      queryGroupRecommendations: jest.fn().mockResolvedValue(null),
    };
    service = new GroupQueryService(
      db,
      groupCacheService,
      friendshipService,
      userService,
      recommendationClient,
    );
  });

  it("rejects invalid UUID and caches NOT_FOUND on missing group", async () => {
    await expect(service.findById("not-a-uuid")).rejects.toThrow(RpcException);

    groupCacheService.get.mockResolvedValueOnce(null);
    db.select.mockReturnValueOnce(makeSelectChain([]));
    await expect(service.findById(VALID_UUID)).rejects.toThrow(RpcException);
    expect(groupCacheService.setNotFound).toHaveBeenCalledWith(VALID_UUID);
  });

  it("loads group from DB on cache miss and attaches membership status", async () => {
    groupCacheService.get.mockResolvedValueOnce(null);
    db.select
      .mockReturnValueOnce(
        makeSelectChain([
          {
            id: VALID_UUID,
            name: "G1",
            status: GroupStatus.ACTIVE,
            owner: { id: "o1" },
          },
        ]),
      )
      .mockReturnValueOnce(
        makeSelectChain([
          { status: GroupMemberStatus.ACTIVE, role: GroupRole.ADMIN },
        ]),
      );

    const dto = await service.findById(VALID_UUID, "u1");
    expect(dto.id).toBe(VALID_UUID);
    expect(dto.membershipStatus).toBe(MembershipStatus.MEMBER);
    expect(dto.userRole).toBe(GroupRole.ADMIN);
    expect(groupCacheService.set).toHaveBeenCalled();
  });

  it("returns pending, invited, banned, and none membership statuses", async () => {
    const cached = { id: VALID_UUID, name: "G1", owner: { id: "o1" } };
    groupCacheService.get.mockResolvedValue(cached);

    // BANNED
    db.select.mockReturnValueOnce(
      makeSelectChain([{ status: GroupMemberStatus.BANNED }]),
    );
    expect((await service.findById(VALID_UUID, "u1")).membershipStatus).toBe(
      MembershipStatus.BANNED,
    );

    // PENDING_APPROVAL
    db.select
      .mockReturnValueOnce(makeSelectChain([]))
      .mockReturnValueOnce(makeSelectChain([{ id: "req-1" }]));
    expect((await service.findById(VALID_UUID, "u1")).membershipStatus).toBe(
      MembershipStatus.PENDING_APPROVAL,
    );

    // INVITED
    db.select
      .mockReturnValueOnce(makeSelectChain([]))
      .mockReturnValueOnce(makeSelectChain([]))
      .mockReturnValueOnce(makeSelectChain([{ id: "inv-1" }]));
    expect((await service.findById(VALID_UUID, "u1")).membershipStatus).toBe(
      MembershipStatus.INVITED,
    );

    // NONE
    db.select
      .mockReturnValueOnce(makeSelectChain([]))
      .mockReturnValueOnce(makeSelectChain([]))
      .mockReturnValueOnce(makeSelectChain([]));
    expect((await service.findById(VALID_UUID, "u1")).membershipStatus).toBe(
      MembershipStatus.NONE,
    );
  });

  it("returns my groups page and empty when user joined no groups", async () => {
    db.select.mockReturnValueOnce(makeSelectChain([]));
    const empty = await service.getMyGroups("u1", { limit: 10 } as any);
    expect(empty.data).toEqual([]);

    const now = new Date();
    db.select
      .mockReturnValueOnce(makeSelectChain([{ groupId: VALID_UUID }]))
      .mockReturnValueOnce(
        makeSelectChain([
          { id: VALID_UUID, name: "G1", createdAt: now, owner: { id: "o1" } },
        ]),
      );
    const page = await service.getMyGroups("u1", { limit: 10 } as any);
    expect(page.data).toHaveLength(1);
  });

  it("recommends groups using AI recommendations with human reasons", async () => {
    friendshipService.getFriendIds.mockResolvedValueOnce(["f1"]);
    db.select
      .mockReturnValueOnce(makeSelectChain([{ groupId: "g-ai" }])) // friend groups
      .mockReturnValueOnce(makeSelectChain([])) // my groups
      .mockReturnValueOnce(
        makeSelectChain([
          {
            id: "g-ai",
            name: "AI Group",
            createdAt: new Date(),
            owner: { id: "o1" },
          },
        ]),
      );

    recommendationClient.queryGroupRecommendations.mockResolvedValueOnce({
      candidates: [
        {
          groupId: "g-ai",
          friendMemberCount: 1,
          reasonCodes: [
            "semantic_interest_match",
            "friend_in_group",
            "emotion_supportive_group",
            "popular_group",
          ],
        },
      ],
    });

    const page = await service.recommendGroups("u1", { limit: 5 } as any);
    expect(page.data).toHaveLength(1);
    expect((page.data[0] as any).recommendationReasons).toContain(
      "Phù hợp với sở thích của bạn",
    );
  });

  it("falls back to public groups when no AI recommendations exist", async () => {
    db.select
      .mockReturnValueOnce(makeSelectChain([])) // my groups
      .mockReturnValueOnce(makeSelectChain([{ id: "g-pub" }])) // public fallback
      .mockReturnValueOnce(
        makeSelectChain([
          {
            id: "g-pub",
            name: "Pub",
            createdAt: new Date(),
            owner: { id: "o1" },
          },
        ]),
      );

    const page = await service.recommendGroups("u1", { limit: 5 } as any);
    expect(page.data).toHaveLength(1);
  });

  it("returns invited groups with inviter names", async () => {
    db.select.mockReturnValueOnce(makeSelectChain([]));
    expect((await service.getInvitedGroups("u1")).data).toEqual([]);

    const now = new Date();
    db.select
      .mockReturnValueOnce(makeSelectChain([{ groupId: VALID_UUID }])) // inviteRows
      .mockReturnValueOnce(
        makeSelectChain([
          { id: VALID_UUID, name: "G1", createdAt: now, owner: { id: "o1" } },
        ]),
      ) // groups
      .mockReturnValueOnce(
        makeSelectChain([{ groupId: VALID_UUID, inviters: ["inv1"] }]),
      ); // invites
    userService.getBaseUsersBatch.mockResolvedValueOnce({
      inv1: { firstName: "An", lastName: "Le" },
    });

    const page = await service.getInvitedGroups("u1", { limit: 10 } as any);
    expect(page.data).toHaveLength(1);
    expect(page.data[0].inviterNames).toEqual(["An Le"]);
  });
});
