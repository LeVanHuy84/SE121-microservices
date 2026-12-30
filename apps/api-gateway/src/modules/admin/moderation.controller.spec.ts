import "reflect-metadata";
import { AppealStatus, SystemRole } from "@repo/dtos";
import { of, firstValueFrom, throwError } from "rxjs";
import { ModerationController } from "./moderation.controller";

describe("ModerationController", () => {
  let postClient: any;
  let controller: ModerationController;

  beforeEach(() => {
    postClient = { send: jest.fn(() => of({ ok: true })) };
    controller = new ModerationController(postClient);
  });

  it("delegates user and admin moderation endpoints", async () => {
    expect(
      await firstValueFrom(
        await controller.getMyModerationRecords("u1", {} as any),
      ),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(
        await controller.getModerationRecordDetail("u1", "m1"),
      ),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(await controller.createAppeal("u1", {} as any)),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(
        await controller.getAdminModerationRecords({} as any),
      ),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(
        await controller.getAdminModerationRecordDetail("m1"),
      ),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(await controller.getAdminAppeals({} as any)),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(
        await controller.reviewAppeal("admin", "a1", {} as any),
      ),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(
        await controller.restoreModeratedContent("admin", "m1", {
          status: AppealStatus.APPROVED,
        }),
      ),
    ).toEqual({ ok: true });
    expect(postClient.send).toHaveBeenCalledWith(
      "moderation.get-record-detail",
      {
        id: "m1",
        userId: null,
        role: SystemRole.ADMIN,
      },
    );
  });

  it("returns trust stats or null on RPC error", async () => {
    postClient.send.mockReturnValueOnce(of({ u1: { trustScore: 95 } }));
    expect(await controller.getMyTrustStats("u1")).toEqual({ trustScore: 95 });

    postClient.send.mockReturnValueOnce(throwError(() => new Error("timeout")));
    expect(await controller.getMyTrustStats("u1")).toBeNull();
  });
});
