import "reflect-metadata";
import { RpcException } from "@nestjs/microservices";
import { GroupSettingService } from "./group-setting.service";

describe("GroupSettingService", () => {
  it("gets group setting and throws when missing", async () => {
    const db = {
      select: jest.fn().mockReturnThis(),
      from: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      limit: jest
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ groupId: "g1", requiredPostApproval: true }]),
    };
    const logService = { log: jest.fn() };
    const service = new GroupSettingService(db as any, logService as any);

    await expect(service.getGroupSettingByGroupId("g1")).rejects.toThrow(
      "Group setting not found",
    );
    const res = await service.getGroupSettingByGroupId("g1");
    expect(res).toBeDefined();
  });

  it("updates group setting, logs diff, and throws RpcException when missing", async () => {
    const tx = {
      select: jest.fn().mockReturnThis(),
      from: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      limit: jest.fn(),
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      returning: jest.fn(),
    };
    const db = { transaction: jest.fn((cb: any) => cb(tx)) };
    const logService = { log: jest.fn().mockResolvedValue(undefined) };
    const service = new GroupSettingService(db as any, logService as any);

    tx.limit.mockResolvedValueOnce([]);
    await expect(
      service.updateGroupSetting("u1", "g1", {
        requiredPostApproval: true,
      } as any),
    ).rejects.toThrow(RpcException);

    tx.limit.mockResolvedValueOnce([
      { groupId: "g1", requiredPostApproval: false },
    ]);
    tx.returning.mockResolvedValueOnce([
      { groupId: "g1", requiredPostApproval: true },
    ]);
    await service.updateGroupSetting("u1", "g1", {
      requiredPostApproval: true,
    } as any);
    expect(logService.log).toHaveBeenCalled();
  });
});
