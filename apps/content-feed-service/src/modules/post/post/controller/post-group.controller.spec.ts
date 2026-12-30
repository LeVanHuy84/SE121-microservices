import "reflect-metadata";
import { PostGroupController } from "./post-group.controller";

describe("PostGroupController", () => {
  it("delegates create, approve, and reject group post patterns", async () => {
    const svc = {
      create: jest.fn().mockResolvedValue({}),
      approvePost: jest.fn().mockResolvedValue(true),
      rejectPost: jest.fn().mockResolvedValue(true),
    };
    const controller = new PostGroupController(svc as any);

    await controller.createPostInGroup({
      userId: "u1",
      groupId: "g1",
      createPostDTO: {} as any,
    });
    await controller.approvePostInGroup({
      userId: "a1",
      groupId: "g1",
      postId: "p1",
    });
    await controller.rejectPostInGroup({
      userId: "a1",
      groupId: "g1",
      postId: "p1",
    });

    expect(svc.approvePost).toHaveBeenCalledWith("a1", "g1", "p1");
    expect(svc.rejectPost).toHaveBeenCalledWith("a1", "g1", "p1");
  });
});
