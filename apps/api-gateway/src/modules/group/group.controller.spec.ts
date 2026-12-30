import "reflect-metadata";
import { of, firstValueFrom } from "rxjs";
import { GroupController } from "./group.controller";

describe("GroupController", () => {
  let client: any;
  let controller: GroupController;

  beforeEach(() => {
    client = { send: jest.fn(() => of({ ok: true })) };
    controller = new GroupController(client);
  });

  it("delegates all group endpoints", async () => {
    expect(await firstValueFrom(controller.healthCheck())).toEqual({
      ok: true,
    });
    expect(await firstValueFrom(controller.getGroupByAdmin({} as any))).toEqual(
      { ok: true },
    );
    expect(
      await firstValueFrom(controller.search({ limit: 10 }, "u1")),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(controller.recommend({ limit: 10 }, "u1")),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(controller.getInvitedGroups({ limit: 10 }, "u1")),
    ).toEqual({ ok: true });
    expect(await firstValueFrom(controller.create("u1", {} as any))).toEqual({
      ok: true,
    });
    expect(await firstValueFrom(controller.findById("g1", "u1"))).toEqual({
      ok: true,
    });
    expect(await firstValueFrom(controller.update("u1", "g1", {}))).toEqual({
      ok: true,
    });
    expect(await firstValueFrom(controller.delete("u1", "g1"))).toEqual({
      ok: true,
    });
    expect(
      await firstValueFrom(controller.getGroupSettings("u1", "g1")),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(
        controller.updateGroupSettings("u1", "g1", {} as any),
      ),
    ).toEqual({ ok: true });
  });
});
