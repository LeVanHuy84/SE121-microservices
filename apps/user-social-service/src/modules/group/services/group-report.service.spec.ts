import "reflect-metadata";
import { RpcException } from "@nestjs/microservices";
import { GroupMemberRange, GroupStatus, ReportStatus } from "@repo/dtos";
import { ReportService } from "./group-report.service";

describe("Group ReportService", () => {
  let db: any;
  let tx: any;
  let userService: any;
  let service: ReportService;

  const makeSelectChain = (result: any) => ({
    from: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    groupBy: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    offset: jest.fn().mockReturnThis(),
    then: (resolve: any, reject: any) =>
      Promise.resolve(result).then(resolve, reject),
  });

  beforeEach(() => {
    tx = {
      select: jest.fn(),
      insert: jest.fn(() => ({
        values: jest.fn().mockReturnValue({
          returning: jest.fn().mockResolvedValue([{ id: "r1" }]),
        }),
      })),
      update: jest.fn(() => ({
        set: jest.fn().mockReturnValue({
          where: jest.fn().mockResolvedValue({ rowCount: 1 }),
        }),
      })),
    };
    db = {
      select: jest.fn(),
      execute: jest.fn(),
      transaction: jest.fn((cb: any) => cb(tx)),
    };
    userService = {
      findOne: jest
        .fn()
        .mockResolvedValue({ firstName: "Admin", lastName: "User" }),
    };
    service = new ReportService(db, userService);
  });

  it("returns dashboard counts", async () => {
    db.select
      .mockReturnValueOnce(makeSelectChain([{ count: "8" }]))
      .mockReturnValueOnce(makeSelectChain([{ count: "3" }]));

    const res = await service.getDashboard({
      from: "2026-12-01",
      to: "2026-12-07",
    } as any);
    expect(res).toEqual({ totalGroups: 8, pendingReports: 3 });
  });

  it("creates a report and rejects duplicate report from same user", async () => {
    tx.select.mockReturnValueOnce(makeSelectChain([{ id: "existing" }]));
    await expect(
      service.createReport("g1", "u1", { reason: "spam" } as any),
    ).rejects.toThrow(RpcException);

    tx.select.mockReturnValueOnce(makeSelectChain([]));
    const report = await service.createReport("g1", "u1", {
      reason: "spam",
    } as any);
    expect(report).toEqual({ id: "r1" });
    expect(tx.update).toHaveBeenCalled();
  });

  it("returns cursor-paginated reports and top reported groups", async () => {
    const d1 = new Date("2026-12-02T00:00:00.000Z");
    const d2 = new Date("2026-12-01T00:00:00.000Z");
    db.select.mockReturnValueOnce(
      makeSelectChain([
        { id: "r1", createdAt: d1 },
        { id: "r2", createdAt: d2 },
      ]),
    );

    const res = await service.getReports({
      groupId: "g1",
      status: ReportStatus.PENDING,
      limit: 1,
      sortBy: "createdAt",
      order: "DESC",
    } as any);
    expect(res.data).toHaveLength(1);
    expect(res.hasNextPage).toBe(true);
    expect(res.nextCursor).toBe(d1);

    db.select.mockReturnValueOnce(
      makeSelectChain([{ groupId: "g1", reportCount: "5" }]),
    );
    const top = await service.getTopReportedGroups(5);
    expect(top).toEqual([{ groupId: "g1", reportCount: 5 }]);
  });

  it("ignores pending reports and validates missing group / no pending reports", async () => {
    tx.select.mockReturnValueOnce(makeSelectChain([]));
    await expect(
      service.ignoreGroupReports("missing", "mod-1"),
    ).rejects.toThrow(RpcException);

    tx.select.mockReturnValueOnce(
      makeSelectChain([{ id: "g1", name: "Test" }]),
    );
    tx.update.mockReturnValueOnce({
      set: jest.fn().mockReturnValue({
        where: jest.fn().mockResolvedValue({ rowCount: 0 }),
      }),
    });
    await expect(service.ignoreGroupReports("g1", "mod-1")).rejects.toThrow(
      RpcException,
    );

    tx.select.mockReturnValueOnce(
      makeSelectChain([{ id: "g1", name: "Test" }]),
    );
    const ok = await service.ignoreGroupReports("g1", "mod-1");
    expect(ok).toBe(true);
  });

  it("bans and unbans group with status validation", async () => {
    tx.select.mockReturnValueOnce(
      makeSelectChain([{ id: "g1", status: GroupStatus.BANNED }]),
    );
    await expect(service.banGroup("g1", "admin-1")).rejects.toThrow(
      RpcException,
    );

    tx.select.mockReturnValueOnce(
      makeSelectChain([
        {
          id: "g1",
          name: "Test",
          status: GroupStatus.ACTIVE,
          owner: { id: "o1" },
        },
      ]),
    );
    expect(await service.banGroup("g1", "admin-1")).toBe(true);

    tx.select.mockReturnValueOnce(
      makeSelectChain([{ id: "g1", status: GroupStatus.ACTIVE }]),
    );
    await expect(service.unbanGroup("g1", "admin-1")).rejects.toThrow(
      RpcException,
    );

    tx.select.mockReturnValueOnce(
      makeSelectChain([
        {
          id: "g1",
          name: "Test",
          status: GroupStatus.BANNED,
          privacy: "PUBLIC",
          members: 10,
          owner: { id: "o1" },
          createdAt: new Date(),
        },
      ]),
    );
    expect(await service.unbanGroup("g1", "admin-1")).toBe(true);
  });

  it("queries admin group list with memberRange and builds report chart", async () => {
    db.select
      .mockReturnValueOnce(
        makeSelectChain([
          {
            id: "g1",
            name: "Group 1",
            status: GroupStatus.ACTIVE,
            members: 50,
            owner: { id: "o1" },
          },
        ]),
      )
      .mockReturnValueOnce(makeSelectChain([{ count: "1" }]));

    const page = await service.getGroupByAdmin({
      name: "Group",
      status: GroupStatus.ACTIVE,
      memberRange: GroupMemberRange.LT_100,
      page: 1,
      limit: 10,
    } as any);
    expect(page.total).toBe(1);

    db.execute.mockResolvedValueOnce({
      rows: [
        { date: "2026-12-01", status: ReportStatus.PENDING, count: "2" },
        { date: "2026-12-01", status: ReportStatus.RESOLVED, count: "1" },
      ],
    });
    const chart = await service.getReportChart({
      from: "2026-12-01",
      to: "2026-12-02",
    } as any);
    const dec1 = chart.find((item) => item.date === "2026-12-01");
    expect(dec1).toEqual({
      date: "2026-12-01",
      pendingCount: 2,
      resolvedCount: 1,
      rejectedCount: 0,
    });
  });
});
