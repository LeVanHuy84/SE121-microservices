import "reflect-metadata";
import { of, firstValueFrom } from "rxjs";
import { ShareController } from "./share.controller";

describe("ShareController", () => {
  let client: any;
  let controller: ShareController;

  beforeEach(() => {
    client = { send: jest.fn(() => of({ ok: true })) };
    controller = new ShareController(client);
  });

  it("delegates all share endpoints", async () => {
    expect(await firstValueFrom(controller.sharePost("u1", {} as any))).toEqual(
      { ok: true },
    );
    expect(
      await firstValueFrom(controller.getMyShares("u1", { limit: 10 })),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(controller.findByUserId("u2", { limit: 10 }, "u1")),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(controller.findByPostId("u1", "p1", { limit: 10 })),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(controller.update("u1", "s1", {} as any)),
    ).toEqual({ ok: true });
    expect(await firstValueFrom(controller.findById("s1", "u1"))).toEqual({
      ok: true,
    });
    expect(await firstValueFrom(controller.remove("u1", "s1"))).toEqual({
      ok: true,
    });
  });
});
