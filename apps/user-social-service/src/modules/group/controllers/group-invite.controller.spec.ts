import "reflect-metadata";
import { GroupInviteController } from "./group-invite.controller";

describe("GroupInviteController", () => {
  it("delegates invite, acceptInvite, and declineInvite", async () => {
    const svc = {
      invite: jest.fn().mockResolvedValue(true),
      acceptInvite: jest.fn().mockResolvedValue(true),
      declineInvite: jest.fn().mockResolvedValue(true),
    };
    const controller = new GroupInviteController(svc as any);

    await controller.invite({
      groupId: "g1",
      inviterId: "u1",
      inviteeId: "u2",
    });
    await controller.acceptInvite({ groupId: "g1", userId: "u2" });
    await controller.declineInvite({ groupId: "g1", userId: "u2" });

    expect(svc.invite).toHaveBeenCalledWith("g1", "u1", "u2");
    expect(svc.acceptInvite).toHaveBeenCalledWith("g1", "u2");
    expect(svc.declineInvite).toHaveBeenCalledWith("g1", "u2");
  });
});
