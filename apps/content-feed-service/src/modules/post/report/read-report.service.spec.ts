import "reflect-metadata";
import { RpcException } from "@nestjs/microservices";
import { ContentStatus, ReportStatus, TargetType } from "@repo/dtos";
import { ReadReportService } from "./read-report.service";

describe("ReadReportService", () => {
  let dataSource: any;
  let reportRepo: any;
  let postRepo: any;
  let service: ReadReportService;

  const makeQb = (rawMany: any[] = [], count = 0, many: any[] = []) => {
    const qb: any = {
      from: jest.fn().mockReturnThis(),
      leftJoin: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      groupBy: jest.fn().mockReturnThis(),
      addGroupBy: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      offset: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      clone: jest.fn(() => qb),
      getRawMany: jest.fn().mockResolvedValue(rawMany),
      getCount: jest.fn().mockResolvedValue(count),
      getMany: jest.fn().mockResolvedValue(many),
    };
    return qb;
  };

  beforeEach(() => {
    dataSource = {
      createQueryBuilder: jest.fn(() => makeQb()),
      getRepository: jest.fn(() => ({
        createQueryBuilder: jest.fn(() => makeQb()),
      })),
    };
    reportRepo = {
      count: jest.fn().mockResolvedValue(5),
      createQueryBuilder: jest.fn(() => makeQb()),
    };
    postRepo = {
      count: jest.fn().mockResolvedValue(12),
    };
    service = new ReadReportService(dataSource, reportRepo, postRepo);
  });

  it("returns dashboard counts for default and explicit date ranges", async () => {
    const res = await service.getDashboard({
      from: "2026-12-01",
      to: "2026-12-07",
    } as any);
    expect(res).toEqual({ totalPosts: 12, pendingReports: 5 });

    const def = await service.getDashboard({} as any);
    expect(def.totalPosts).toBe(12);
  });

  it("returns cursor-paginated reports", async () => {
    const d1 = new Date("2026-12-02T00:00:00.000Z");
    const d2 = new Date("2026-12-01T00:00:00.000Z");
    reportRepo.createQueryBuilder.mockReturnValueOnce(
      makeQb([], 0, [
        { id: "r1", createdAt: d1 },
        { id: "r2", createdAt: d2 },
      ]),
    );

    const res = await service.getReports({
      groupId: "g1",
      status: ReportStatus.PENDING,
      limit: 1,
      cursor: "2026-12-03T00:00:00.000Z",
      order: "DESC",
    } as any);

    expect(res.data).toHaveLength(1);
    expect(res.hasNextPage).toBe(true);
    expect(res.nextCursor).toBe(d1.toISOString());
  });

  it("validates targetType and returns content entries", async () => {
    await expect(service.getContentEntry({} as any)).rejects.toThrow(
      RpcException,
    );
    await expect(
      service.getContentEntry({ targetType: "INVALID" } as any),
    ).rejects.toThrow(RpcException);

    dataSource.createQueryBuilder.mockReturnValueOnce(
      makeQb(
        [
          {
            id: "p1",
            content: "hello",
            media: ["a.png"],
            reportCount: "3",
            isDeleted: false,
            createdAt: new Date(),
          },
        ],
        1,
      ),
    );
    const page = await service.getContentEntry({
      targetType: TargetType.POST,
      status: ContentStatus.ACTIVE,
      query: "hel",
      page: 1,
      limit: 10,
    } as any);
    expect(page.data).toHaveLength(1);
    expect(page.data[0].status).toBe(ContentStatus.ACTIVE);
    expect(page.data[0].reportPendingCount).toBe(3);
  });

  it("builds content chart merging posts, comments, and shares", async () => {
    dataSource.getRepository
      .mockReturnValueOnce({
        createQueryBuilder: () => makeQb([{ date: "2026-12-01", count: "4" }]),
      })
      .mockReturnValueOnce({
        createQueryBuilder: () => makeQb([{ date: "2026-12-01", count: "2" }]),
      })
      .mockReturnValueOnce({
        createQueryBuilder: () => makeQb([{ date: "2026-12-01", count: "1" }]),
      });

    const chart = await service.getContentChart({
      from: "2026-12-01",
      to: "2026-12-02",
    } as any);
    expect(chart.length).toBeGreaterThanOrEqual(2);
    expect(chart.find((item) => item.date === "2026-12-01")).toEqual({
      date: "2026-12-01",
      postCount: 4,
      commentCount: 2,
      shareCount: 1,
    });
  });

  it("builds report chart grouping by status", async () => {
    dataSource.getRepository.mockReturnValueOnce({
      createQueryBuilder: () =>
        makeQb([
          { date: "2026-12-01", status: ReportStatus.PENDING, count: "3" },
          { date: "2026-12-01", status: ReportStatus.RESOLVED, count: "2" },
          { date: "2026-12-01", status: ReportStatus.REJECTED, count: "1" },
        ]),
    });

    const chart = await service.getReportChart({
      from: "2026-12-01",
      to: "2026-12-02",
    } as any);
    expect(chart.find((item) => item.date === "2026-12-01")).toEqual({
      date: "2026-12-01",
      pendingCount: 3,
      resolvedCount: 2,
      rejectedCount: 1,
    });
  });
});
