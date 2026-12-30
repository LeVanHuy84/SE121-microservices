import "reflect-metadata";
import { ReactionController } from "./reaction.controller";

describe("ReactionController", () => {
  it("delegates react, disReact, and getReactions", async () => {
    const svc = {
      react: jest.fn().mockResolvedValue({}),
      disReact: jest.fn().mockResolvedValue(true),
      getReactions: jest.fn().mockResolvedValue([]),
    };
    const controller = new ReactionController(svc as any);

    await controller.react({ userId: "u1", dto: {} as any });
    await controller.disReact({ userId: "u1", dto: {} as any });
    await controller.getReactions({} as any);

    expect(svc.react).toHaveBeenCalled();
    expect(svc.disReact).toHaveBeenCalled();
    expect(svc.getReactions).toHaveBeenCalled();
  });
});
