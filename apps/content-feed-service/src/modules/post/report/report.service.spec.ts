import "reflect-metadata";
import { RpcException } from "@nestjs/microservices";
import { TargetType } from "@repo/dtos";
import { ReportService } from "./report.service";

describe("ReportService", () => {
  let reportRepo: any;
  let outboxRepo: any;
  let postRepo: any;
  let postStatRepo: any;
  let commentStatRepo: any;
  let shareStatRepo: any;
  let userClient: any;
  let manager: any;
  let service: ReportService;

  const makeQb = (overrides: Record<string, any> = {}) => ({
    update: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    from: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    execute: jest.fn().mockResolvedValue({ affected: 1 }),
    getRawOne: jest.fn().mockResolvedValue({
      userId: "owner-1",
      rootId: "post-1",
      rootType: "POST",
    }),
    ...overrides,
  });

  beforeEach(() => {
    manager = {
      createQueryBuilder: jest.fn(() => makeQb()),
      create: jest.fn((_e, data) => data),
      save: jest.fn().mockResolvedValue(undefined),
    };
    reportRepo = {
      create: jest.fn((d) => ({ id: "r1", ...d })),
      save: jest.fn((d) => Promise.resolve(d)),
      manager: {
        transaction: jest.fn((cb) => cb(manager)),
      },
    };
    outboxRepo = { create: jest.fn((d) => d) };
    postRepo = { findOne: jest.fn() };
    postStatRepo = { increment: jest.fn().mockResolvedValue(undefined) };
    commentStatRepo = { increment: jest.fn().mockResolvedValue(undefined) };
    shareStatRepo = { increment: jest.fn().mockResolvedValue(undefined) };
    userClient = {
      getUserInfo: jest
        .fn()
        .mockResolvedValue({ firstName: "Mod", lastName: "One" }),
    };

    service = new ReportService(
      reportRepo,
      outboxRepo,
      postRepo,
      postStatRepo,
      commentStatRepo,
      shareStatRepo,
      userClient,
    );
  });

  it("creates post report and increments report stat", async () => {
    postRepo.findOne.mockResolvedValueOnce({ id: "p1", groupId: "g1" });
    const res = await service.createReport("u1", {
      targetId: "p1",
      targetType: TargetType.POST,
      reason: "spam",
    } as any);
    expect(res.reporterId).toBe("u1");
    expect(postStatRepo.increment).toHaveBeenCalledWith(
      { postId: "p1" },
      "reports",
      1,
    );
  });

  it("throws when creating report for missing post", async () => {
    postRepo.findOne.mockResolvedValueOnce(null);
    await expect(
      service.createReport("u1", {
        targetId: "missing",
        targetType: TargetType.POST,
      } as any),
    ).rejects.toThrow("Post not found");
  });

  it("creates comment and share reports and increments respective stats", async () => {
    await service.createReport("u1", {
      targetId: "c1",
      targetType: TargetType.COMMENT,
    } as any);
    expect(commentStatRepo.increment).toHaveBeenCalledWith(
      { commentId: "c1" },
      "reports",
      1,
    );

    await service.createReport("u1", {
      targetId: "s1",
      targetType: TargetType.SHARE,
    } as any);
    expect(shareStatRepo.increment).toHaveBeenCalledWith(
      { shareId: "s1" },
      "reports",
      1,
    );
  });

  it("resolves target report and writes domain, logging, and notification outbox events", async () => {
    const ok = await service.resolveTarget("p1", TargetType.POST, "mod-1");
    expect(ok).toBe(true);
    expect(manager.save).toHaveBeenCalledTimes(2);
  });

  it("throws 409 when target was already removed during resolve", async () => {
    manager.createQueryBuilder
      .mockReturnValueOnce(makeQb()) // update reports
      .mockReturnValueOnce(makeQb()) // getTargetOwner
      .mockReturnValueOnce(
        makeQb({ execute: jest.fn().mockResolvedValue({ affected: 0 }) }),
      ); // soft delete

    await expect(
      service.resolveTarget("p1", TargetType.POST, "mod-1"),
    ).rejects.toThrow(RpcException);
  });

  it("rejects pending reports and throws 409 if none are pending", async () => {
    const ok = await service.rejectReport("p1", TargetType.POST, "mod-1");
    expect(ok).toBe(true);
    expect(manager.save).toHaveBeenCalledTimes(1);

    manager.createQueryBuilder.mockReturnValueOnce(
      makeQb({ execute: jest.fn().mockResolvedValue({ affected: 0 }) }),
    );
    await expect(
      service.rejectReport("p1", TargetType.POST, "mod-1"),
    ).rejects.toThrow(RpcException);
  });
});
