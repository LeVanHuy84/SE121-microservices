import "reflect-metadata";
import { RpcException } from "@nestjs/microservices";
import {
  GroupPermission,
  GroupPrivacy,
  GroupRole,
  PostGroupStatus,
} from "@repo/dtos";
import { PostGroupService } from "./post-group.service";

describe("PostGroupService", () => {
  let manager: any;
  let dataSource: any;
  let postCache: any;
  let outboxService: any;
  let service: PostGroupService;

  beforeEach(() => {
    manager = {
      create: jest.fn((_entity, data) => ({ ...(data || {}) })),
      save: jest.fn((data) =>
        Promise.resolve({
          id: "p1",
          createdAt: new Date(),
          postStat: {},
          ...(data || {}),
        }),
      ),
      findOne: jest.fn(),
    };
    dataSource = {
      transaction: jest.fn((cb: any) => cb(manager)),
    };
    postCache = {
      getGroupUserPermission: jest.fn(),
    };
    outboxService = {
      createAnalysisEvent: jest.fn().mockResolvedValue(undefined),
    };
    service = new PostGroupService(dataSource, postCache, outboxService);
  });

  it("rejects empty groupId or non-member on create", async () => {
    await expect(
      service.create("u1", "", { content: "hi" } as any),
    ).rejects.toThrow(RpcException);

    postCache.getGroupUserPermission.mockResolvedValueOnce({
      isMember: false,
      permissions: [],
    });
    await expect(
      service.create("u1", "g1", { content: "hi" } as any),
    ).rejects.toThrow(RpcException);
  });

  it("creates published group post with media when user is owner", async () => {
    postCache.getGroupUserPermission.mockResolvedValueOnce({
      isMember: true,
      role: GroupRole.OWNER,
      permissions: [],
      privacy: GroupPrivacy.PRIVATE,
      requireApproval: true,
    });

    const res = await service.create("u1", "g1", {
      content: "hello group",
      media: [{ publicId: "pub-1", url: "https://img/1.png", type: "IMAGE" }],
    } as any);

    expect(res.status).toBe(PostGroupStatus.PUBLISHED);
    expect(outboxService.createAnalysisEvent).toHaveBeenCalled();
  });

  it("creates pending group post when approval is required", async () => {
    postCache.getGroupUserPermission.mockResolvedValueOnce({
      isMember: true,
      role: GroupRole.MEMBER,
      permissions: [],
      privacy: GroupPrivacy.PUBLIC,
      requireApproval: true,
    });

    const res = await service.create("u1", "g1", {
      content: "pending post",
    } as any);
    expect(res.status).toBe(PostGroupStatus.PENDING);
    expect(outboxService.createAnalysisEvent).not.toHaveBeenCalled();
  });

  it("approves pending post and validates errors", async () => {
    manager.findOne.mockResolvedValueOnce(null);
    await expect(service.approvePost("u1", "g1", "p1")).rejects.toThrow(
      RpcException,
    );

    manager.findOne.mockResolvedValueOnce({
      id: "p1",
      groupId: "g1",
      postGroupInfo: { status: PostGroupStatus.PUBLISHED },
    });
    await expect(service.approvePost("u1", "g1", "p1")).rejects.toThrow(
      RpcException,
    );

    manager.findOne.mockResolvedValueOnce({
      id: "p1",
      groupId: "g-other",
      postGroupInfo: { status: PostGroupStatus.PENDING },
    });
    await expect(service.approvePost("u1", "g1", "p1")).rejects.toThrow(
      RpcException,
    );

    manager.findOne.mockResolvedValueOnce({
      id: "p1",
      groupId: "g1",
      content: "ok",
      postGroupInfo: { status: PostGroupStatus.PENDING },
    });
    postCache.getGroupUserPermission.mockResolvedValueOnce({
      role: GroupRole.ADMIN,
      permissions: [GroupPermission.APPROVE_POST],
    });
    expect(await service.approvePost("u1", "g1", "p1")).toBe(true);
    expect(outboxService.createAnalysisEvent).toHaveBeenCalled();
  });

  it("rejects pending post and validates permission", async () => {
    manager.findOne.mockResolvedValueOnce({
      id: "p1",
      groupId: "g1",
      content: "nope",
      postGroupInfo: { status: PostGroupStatus.PENDING },
    });
    postCache.getGroupUserPermission.mockResolvedValueOnce({
      role: GroupRole.MEMBER,
      permissions: [],
    });
    await expect(service.rejectPost("u1", "g1", "p1")).rejects.toThrow(
      RpcException,
    );

    manager.findOne.mockResolvedValueOnce({
      id: "p1",
      groupId: "g1",
      content: "nope",
      postGroupInfo: { status: PostGroupStatus.PENDING },
    });
    postCache.getGroupUserPermission.mockResolvedValueOnce({
      role: GroupRole.OWNER,
      permissions: [],
    });
    expect(await service.rejectPost("u1", "g1", "p1")).toBe(true);
  });
});
