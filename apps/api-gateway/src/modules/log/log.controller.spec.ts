import "reflect-metadata";
import { UnauthorizedException } from "@nestjs/common";
import { of, firstValueFrom } from "rxjs";
import { LogController } from "./log.controller";

describe("LogController", () => {
  let client: any;
  let controller: LogController;

  beforeEach(() => {
    client = { send: jest.fn(() => of({ ok: true })) };
    controller = new LogController(client);
  });

  it("delegates audit log and user activity log with auth check", async () => {
    expect(await firstValueFrom(controller.getAuditLog({} as any))).toEqual({
      ok: true,
    });
    expect(() => controller.getUserActivityLog("", {} as any)).toThrow(
      UnauthorizedException,
    );
    expect(
      await firstValueFrom(controller.getUserActivityLog("u1", {} as any)),
    ).toEqual({ ok: true });
  });
});
