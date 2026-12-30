import "reflect-metadata";
import { TargetType } from "@repo/dtos";
import { of, firstValueFrom } from "rxjs";
import { ReportController } from "./report.controller";

describe("ReportController", () => {
  let client: any;
  let controller: ReportController;

  beforeEach(() => {
    client = { send: jest.fn(() => of({ ok: true })) };
    controller = new ReportController(client);
  });

  it("delegates all content report endpoints", async () => {
    expect(
      await firstValueFrom(controller.createReport("u1", {} as any)),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(
        controller.resolveReportTarget("mod-1", {
          targetId: "p1",
          targetType: TargetType.POST,
        }),
      ),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(
        controller.ignoreReport("mod-1", {
          targetId: "p1",
          targetType: TargetType.POST,
        }),
      ),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(controller.getMyReports("u1", {} as any)),
    ).toEqual({ ok: true });
    expect(await firstValueFrom(controller.getReports({} as any))).toEqual({
      ok: true,
    });
  });
});
