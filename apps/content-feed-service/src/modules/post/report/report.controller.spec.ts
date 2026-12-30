import "reflect-metadata";
import { TargetType } from "@repo/dtos";
import { ReportController } from "./report.controller";

describe("ReportController", () => {
  it("delegates all report TCP patterns", async () => {
    const reportService = {
      createReport: jest.fn().mockResolvedValue({}),
      resolveTarget: jest.fn().mockResolvedValue(true),
      rejectReport: jest.fn().mockResolvedValue(true),
    };
    const readReportService = {
      getDashboard: jest.fn().mockResolvedValue({}),
      getReports: jest.fn().mockResolvedValue({}),
      getContentEntry: jest.fn().mockResolvedValue({}),
      getContentChart: jest.fn().mockResolvedValue([]),
      getReportChart: jest.fn().mockResolvedValue([]),
    };
    const controller = new ReportController(
      reportService as any,
      readReportService as any,
    );

    await controller.createReport({ userId: "u1", createReportDto: {} as any });
    await controller.resolveReportTarget({
      targetId: "p1",
      targetType: TargetType.POST,
      userId: "a1",
    });
    await controller.rejectReport({
      targetId: "p1",
      targetType: TargetType.POST,
      userId: "a1",
    });
    await controller.getDashboard({} as any);
    await controller.getReports({} as any);
    await controller.getContentEntry({} as any);
    await controller.getContentChart({} as any);
    await controller.getReportChar({} as any);

    expect(reportService.resolveTarget).toHaveBeenCalledWith(
      "p1",
      TargetType.POST,
      "a1",
    );
    expect(readReportService.getReportChart).toHaveBeenCalled();
  });
});
