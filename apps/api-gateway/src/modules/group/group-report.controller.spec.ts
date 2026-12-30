import "reflect-metadata";
import { of, firstValueFrom } from "rxjs";
import { GroupReportController } from "./group-report.controller";

describe("GroupReportController", () => {
  let client: any;
  let controller: GroupReportController;

  beforeEach(() => {
    client = { send: jest.fn(() => of({ ok: true })) };
    controller = new GroupReportController(client);
  });

  it("delegates all group report endpoints", async () => {
    expect(
      await firstValueFrom(controller.createGroupReport("g1", {} as any, "u1")),
    ).toEqual({ ok: true });
    expect(await firstValueFrom(controller.getGroupReports({} as any))).toEqual(
      { ok: true },
    );
    expect(await firstValueFrom(controller.getTopReportedGroups(5))).toEqual({
      ok: true,
    });
    expect(
      await firstValueFrom(controller.ignoreGroupReport("g1", "mod-1")),
    ).toEqual({ ok: true });
    expect(await firstValueFrom(controller.banGroup("g1", "mod-1"))).toEqual({
      ok: true,
    });
    expect(await firstValueFrom(controller.unbanGroup("g1", "mod-1"))).toEqual({
      ok: true,
    });
  });
});
