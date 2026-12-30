import "reflect-metadata";
jest.mock("../mongo/schema/audit-log.schema", () => ({
  AuditLog: class AuditLog {},
}));
jest.mock("../mongo/schema/user-activity.schema", () => ({
  UserActivityLog: class UserActivityLog {},
}));
import { SortOrder } from "@repo/dtos";
import { LogService } from "./log.service";

describe("LogService", () => {
  const makeModel = (rows: any[]) => ({
    find: jest.fn().mockReturnValue({
      sort: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue(rows),
    }),
  });

  it("queries audit logs with filters and cursor pagination", async () => {
    const d1 = new Date("2026-01-02T00:00:00.000Z");
    const d2 = new Date("2026-01-01T00:00:00.000Z");
    const auditModel = makeModel([
      {
        _id: "1",
        actorId: "a1",
        targetId: "t1",
        logType: "MOD",
        action: "BAN",
        createdAt: d1,
      },
      {
        _id: "2",
        actorId: "a1",
        targetId: "t2",
        logType: "MOD",
        action: "WARN",
        createdAt: d2,
      },
    ]);
    const service = new LogService(auditModel as any, makeModel([]) as any);

    const res = await service.getAuditLog({
      actorId: "a1",
      logType: "MOD" as any,
      limit: 1,
      cursor: d1.toISOString(),
      sortBy: "createdAt",
      order: SortOrder.DESC,
    } as any);
    expect(res.data).toHaveLength(1);
    expect(res.hasNextPage).toBe(true);
    expect(res.nextCursor).toEqual(d1);
  });

  it("queries user activity logs with date range and ASC cursor", async () => {
    const d1 = new Date("2026-01-01T00:00:00.000Z");
    const d2 = new Date("2026-01-02T00:00:00.000Z");
    const activityModel = makeModel([
      {
        _id: "1",
        actorId: "u1",
        activityType: "POST_CREATED",
        targetId: "p1",
        createdAt: d1,
      },
      {
        _id: "2",
        actorId: "u1",
        activityType: "POST_CREATED",
        targetId: "p2",
        createdAt: d2,
      },
    ]);
    const service = new LogService(makeModel([]) as any, activityModel as any);

    const res = await service.getUserActivityLog("u1", {
      activityType: "POST_CREATED" as any,
      fromDate: d1,
      toDate: d2,
      limit: 1,
      cursor: d1.toISOString(),
      sortBy: "createdAt",
      order: SortOrder.ASC,
    } as any);
    expect(res.data).toHaveLength(1);
    expect(res.hasNextPage).toBe(true);
  });
});
