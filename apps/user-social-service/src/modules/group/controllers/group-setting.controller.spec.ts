import "reflect-metadata";
import { GroupSettingController } from "./group-setting.controller";

describe("GroupSettingController", () => {
  it("delegates get and update group settings", async () => {
    const svc = {
      getGroupSettingByGroupId: jest.fn().mockResolvedValue({}),
      updateGroupSetting: jest.fn().mockResolvedValue({}),
    };
    const controller = new GroupSettingController(svc as any);

    await controller.getGroupSetting({ userId: "u1", groupId: "g1" });
    await controller.updateGroupSetting({
      userId: "u1",
      groupId: "g1",
      settings: {} as any,
    });

    expect(svc.getGroupSettingByGroupId).toHaveBeenCalledWith("g1");
    expect(svc.updateGroupSetting).toHaveBeenCalledWith("u1", "g1", {});
  });
});
