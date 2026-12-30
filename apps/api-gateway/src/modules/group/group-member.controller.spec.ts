import "reflect-metadata";
import { GroupRole } from "@repo/dtos";
import { of, firstValueFrom } from "rxjs";
import { GroupMemberController } from "./group-member.controller";

describe("GroupMemberController", () => {
  let client: any;
  let controller: GroupMemberController;

  beforeEach(() => {
    client = { send: jest.fn(() => of({ ok: true })) };
    controller = new GroupMemberController(client);
  });

  it("delegates all group member endpoints", async () => {
    expect(
      await firstValueFrom(await controller.leaveGroup("g1", "u1")),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(await controller.removeMember("g1", "m1", "u1")),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(await controller.banMember("g1", "m1", "u1")),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(await controller.unbanMember("g1", "m1", "u1")),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(
        await controller.changeRole("g1", "m1", GroupRole.ADMIN, "u1"),
      ),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(
        await controller.changePermission("g1", "m1", [], "u1"),
      ),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(await controller.getMembers("g1", {} as any, "u1")),
    ).toEqual({ ok: true });
  });
});
