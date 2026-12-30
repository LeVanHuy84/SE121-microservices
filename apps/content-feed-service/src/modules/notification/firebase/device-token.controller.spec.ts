import "reflect-metadata";
import { DeviceTokenController } from "./device-token.controller";

describe("DeviceTokenController", () => {
  it("delegates all device token TCP patterns", async () => {
    const svc = {
      registerToken: jest.fn().mockResolvedValue({}),
      removeToken: jest.fn().mockResolvedValue(true),
      getAllTokensByUserId: jest.fn().mockResolvedValue([]),
      removeAllUserTokens: jest.fn().mockResolvedValue(true),
    };
    const controller = new DeviceTokenController(svc as any);

    await controller.registerToken({ userId: "u1", token: "t1" } as any);
    await controller.removeToken({ userId: "u1", token: "t1" } as any);
    await controller.getUserTokens("u1");
    await controller.removeAllUserTokens("u1");

    expect(svc.getAllTokensByUserId).toHaveBeenCalledWith("u1");
    expect(svc.removeAllUserTokens).toHaveBeenCalledWith("u1");
  });
});
