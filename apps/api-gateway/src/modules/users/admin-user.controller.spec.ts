import "reflect-metadata";
import { SystemRole } from "@repo/dtos";
import { of, firstValueFrom, throwError } from "rxjs";
import { AdminUserController } from "./admin-user.controller";

describe("AdminUserController", () => {
  let client: any;
  let contentFeedClient: any;
  let controller: AdminUserController;

  beforeEach(() => {
    client = { send: jest.fn(() => of({ ok: true })) };
    contentFeedClient = { send: jest.fn(() => of({})) };
    controller = new AdminUserController(client, contentFeedClient);
  });

  it("enriches system users with trustStats and handles trustStats RPC error", async () => {
    client.send.mockReturnValueOnce(of({ data: [], total: 0 }));
    expect(await controller.getSystemUsers({})).toEqual({ data: [], total: 0 });

    client.send.mockReturnValueOnce(of({ data: [{ id: "u1" }], total: 1 }));
    contentFeedClient.send.mockReturnValueOnce(of({ u1: { trustScore: 88 } }));
    const res = await controller.getSystemUsers({});
    expect(res.data[0].trustStats).toEqual({ trustScore: 88 });

    client.send.mockReturnValueOnce(of({ data: [{ id: "u1" }], total: 1 }));
    contentFeedClient.send.mockReturnValueOnce(
      throwError(() => new Error("down")),
    );
    const fallback = await controller.getSystemUsers({});
    expect(fallback.data[0].trustStats).toBeUndefined();
  });

  it("delegates trust stats, create, update role, ban, and unban", async () => {
    contentFeedClient.send.mockReturnValueOnce(of({ u1: { trustScore: 90 } }));
    expect(await controller.getUserTrustStats("u1")).toEqual({
      trustScore: 90,
    });

    expect(
      await firstValueFrom(controller.createSystemUser({} as any, "admin")),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(
        controller.updateSystemUserRole("u1", SystemRole.MODERATOR, "admin"),
      ),
    ).toEqual({ ok: true });
    expect(await firstValueFrom(controller.banUser("u1", "admin"))).toEqual({
      ok: true,
    });
    expect(await firstValueFrom(controller.unbanUser("u1", "admin"))).toEqual({
      ok: true,
    });
  });
});
