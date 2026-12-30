import "reflect-metadata";
import { PolicyController } from "./policy.controller";

describe("PolicyController", () => {
  let policies: any;
  let controller: PolicyController;

  beforeEach(() => {
    policies = {
      status: jest.fn().mockResolvedValue({ accepted: true }),
      accept: jest.fn().mockResolvedValue({ accepted: true }),
    };
    controller = new PolicyController(policies);
  });

  it("delegates status and accept to PolicyService", async () => {
    expect(await controller.status("u1")).toEqual({ accepted: true });
    expect(await controller.accept("u1", {} as any)).toEqual({
      accepted: true,
    });
  });
});
