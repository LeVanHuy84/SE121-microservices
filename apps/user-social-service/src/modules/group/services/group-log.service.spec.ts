import "reflect-metadata";
import { GroupEventLog } from "@repo/dtos";
import { GroupLogService } from "./group-log.service";

describe("GroupLogService", () => {
  let db: any;
  let service: GroupLogService;

  const makeSelectChain = (rows: any[]) => ({
    from: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    limit: jest.fn().mockResolvedValue(rows),
  });

  beforeEach(() => {
    db = {
      select: jest.fn(),
      insert: jest.fn(() => ({
        values: jest.fn().mockResolvedValue(undefined),
      })),
    };
    service = new GroupLogService(db);
  });

  it("inserts group log entry via tx", async () => {
    const tx = {
      insert: jest.fn(() => ({
        values: jest.fn().mockResolvedValue(undefined),
      })),
    };
    await service.log(tx, {
      groupId: "g1",
      userId: "u1",
      eventType: GroupEventLog.POST_APPROVED,
      content: "approved",
    });
    expect(tx.insert).toHaveBeenCalled();
  });

  it("queries logs with date, eventType, and cursor filters (DESC & ASC)", async () => {
    const d1 = new Date("2026-12-01T00:00:00.000Z");
    const d2 = new Date("2026-12-02T00:00:00.000Z");
    db.select.mockReturnValueOnce(
      makeSelectChain([
        { id: "l1", createdAt: d1 },
        { id: "l2", createdAt: d2 },
      ]),
    );
    const descRes = await service.getLogsByGroupId("g1", {
      startTime: "2026-12-01",
      endTime: "2026-12-31",
      eventType: GroupEventLog.POST_APPROVED,
      cursor: "2026-12-30",
      sortBy: "createdAt",
      order: "DESC",
      limit: 2,
    } as any);
    expect(descRes.data).toHaveLength(1);
    expect(descRes.hasNextPage).toBe(true);
    expect(descRes.nextCursor).toBe(d1);

    db.select.mockReturnValueOnce(
      makeSelectChain([{ id: "l3", createdAt: d1 }]),
    );
    const ascRes = await service.getLogsByGroupId("g1", {
      cursor: "l0",
      sortBy: "id",
      order: "ASC",
      limit: 5,
    } as any);
    expect(ascRes.data).toHaveLength(1);
    expect(ascRes.hasNextPage).toBe(false);
    expect(ascRes.nextCursor).toBeNull();
  });
});
