import "reflect-metadata";
import { GroupRole } from "@repo/dtos";
import { GroupMemberController } from "./group-member.controller";

describe("GroupMemberController", () => {
  it("delegates all group member TCP patterns", async () => {
    const service = {
      leaveGroup: jest.fn().mockResolvedValue(true),
      removeMember: jest.fn().mockResolvedValue(true),
      banMember: jest.fn().mockResolvedValue(true),
      unbanMember: jest.fn().mockResolvedValue(true),
      changeRole: jest.fn().mockResolvedValue({}),
      addPermission: jest.fn().mockResolvedValue({}),
      getMembers: jest.fn().mockResolvedValue({}),
      getMemberUserIds: jest.fn().mockResolvedValue(["u1"]),
    };
    const controller = new GroupMemberController(service as any);

    await controller.leaveGroup({ groupId: "g1", userId: "u1" });
    await controller.removeMember({
      groupId: "g1",
      memberId: "m1",
      userId: "a1",
    });
    await controller.banMember({ groupId: "g1", memberId: "m1", userId: "a1" });
    await controller.unbanMember({
      groupId: "g1",
      memberId: "m1",
      userId: "a1",
    });
    await controller.changeRole({
      groupId: "g1",
      memberId: "m1",
      userId: "a1",
      newRole: GroupRole.ADMIN,
    });
    await controller.changePermission({
      groupId: "g1",
      memberId: "m1",
      userId: "a1",
      permissions: [],
    });
    await controller.getMembers({ groupId: "g1", filter: {} as any });
    expect(await controller.getMemberUserIds({ groupId: "g1" })).toEqual([
      "u1",
    ]);
  });
});
