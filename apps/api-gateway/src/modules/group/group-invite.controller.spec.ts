import "reflect-metadata";
import { of, firstValueFrom } from "rxjs";
import { GroupInviteController } from "./group-invite.controller";

describe("GroupInviteController", () => {
  let client: any;
  let controller: GroupInviteController;

  beforeEach(() => {
    client = { send: jest.fn(() => of({ ok: true })) };
    controller = new GroupInviteController(client);
  });

  it("delegates accept, decline, and inviteUser", async () => {
    expect(
      await firstValueFrom(await controller.acceptInvite("g1", "u1")),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(await controller.declineInvite("g1", "u1")),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(await controller.inviteUser("g1", "u2", "u1")),
    ).toEqual({ ok: true });
  });
});
