import "reflect-metadata";
import { of, firstValueFrom } from "rxjs";
import { AdminController } from "./admin.controller";

describe("AdminController", () => {
  let userSocialClient: any;
  let postClient: any;
  let controller: AdminController;

  beforeEach(() => {
    userSocialClient = { send: jest.fn() };
    postClient = { send: jest.fn() };
    controller = new AdminController(userSocialClient, postClient);
  });

  it("delegates contents and content-chart queries", async () => {
    postClient.send.mockReturnValue(of({ ok: true }));
    expect(await firstValueFrom(controller.getContentEntry({} as any))).toEqual(
      { ok: true },
    );
    expect(
      await controller
        .getPostDashboard({} as any)
        .then((o: any) => firstValueFrom(o)),
    ).toEqual({ ok: true });
  });

  it("aggregates admin dashboard counts across user and post services", async () => {
    userSocialClient.send
      .mockReturnValueOnce(of({ activeUsers: 50 }))
      .mockReturnValueOnce(of({ totalGroups: 8, pendingReports: 2 }));
    postClient.send.mockReturnValueOnce(
      of({ totalPosts: 120, pendingReports: 5 }),
    );

    const res = await controller.getDashboard({} as any);
    expect(res).toEqual({
      activeUsers: 50,
      totalPosts: 120,
      totalGroups: 8,
      pendingReports: 7,
    });
  });

  it("merges and sorts content and group report charts by date", async () => {
    postClient.send.mockReturnValueOnce(
      of([
        {
          date: "2026-12-02",
          pendingCount: 1,
          resolvedCount: 2,
          rejectedCount: 0,
        },
        {
          date: "2026-12-01",
          pendingCount: 3,
          resolvedCount: 1,
          rejectedCount: 1,
        },
      ]),
    );
    userSocialClient.send.mockReturnValueOnce(
      of([
        {
          date: "2026-12-01",
          pendingCount: 2,
          resolvedCount: 0,
          rejectedCount: 1,
        },
        {
          date: "2026-12-03",
          pendingCount: 1,
          resolvedCount: 0,
          rejectedCount: 0,
        },
      ]),
    );

    const chart = await controller.getReportChart({} as any);
    expect(chart).toEqual([
      {
        date: "2026-12-01",
        pendingCount: 5,
        resolvedCount: 1,
        rejectedCount: 2,
      },
      {
        date: "2026-12-02",
        pendingCount: 1,
        resolvedCount: 2,
        rejectedCount: 0,
      },
      {
        date: "2026-12-03",
        pendingCount: 1,
        resolvedCount: 0,
        rejectedCount: 0,
      },
    ]);
  });
});
