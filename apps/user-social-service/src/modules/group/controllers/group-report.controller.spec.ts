import "reflect-metadata";
import { ReportController } from "./group-report.controller";

describe("ReportController", () => {
  it("delegates all group report TCP patterns", async () => {
    const reportService = {
      getDashboard: jest.fn().mockResolvedValue({}),
      createReport: jest.fn().mockResolvedValue({}),
      getReports: jest.fn().mockResolvedValue({}),
      getTopReportedGroups: jest.fn().mockResolvedValue([]),
      ignoreGroupReports: jest.fn().mockResolvedValue(true),
      banGroup: jest.fn().mockResolvedValue(true),
      unbanGroup: jest.fn().mockResolvedValue(true),
      getGroupByAdmin: jest.fn().mockResolvedValue({}),
      getReportChart: jest.fn().mockResolvedValue([]),
    };
    const controller = new ReportController(reportService as any);

    await controller.getDashboard({} as any);
    await controller.createGroupReport({
      groupId: "g1",
      reporterId: "u1",
      createGroupReport: {} as any,
    });
    await controller.getReportsByGroup({} as any);
    await controller.getTopReportedGroups({ topN: 5 });
    await controller.ignoreGroupReports({ groupId: "g1", actorId: "a1" });
    await controller.banGroup({ groupId: "g1", actorId: "a1" });
    await controller.unbanGroup({ groupId: "g1", actorId: "a1" });
    await controller.getGroupByAdmin({} as any);
    await controller.getGroupReportChart({} as any);

    expect(reportService.getTopReportedGroups).toHaveBeenCalledWith(5);
    expect(reportService.banGroup).toHaveBeenCalledWith("g1", "a1");
  });
});
