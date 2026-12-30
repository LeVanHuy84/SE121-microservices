import "reflect-metadata";
import { CommentController } from "./comment.controller";

describe("CommentController", () => {
  it("delegates all comment TCP patterns", async () => {
    const commentService = {
      create: jest.fn().mockResolvedValue({}),
      update: jest.fn().mockResolvedValue({}),
      remove: jest.fn().mockResolvedValue(true),
    };
    const queryService = {
      findById: jest.fn().mockResolvedValue({}),
      findByQuery: jest.fn().mockResolvedValue({ data: [] }),
    };
    const controller = new CommentController(
      commentService as any,
      queryService as any,
    );

    await controller.create({ userId: "u1", dto: {} as any });
    await controller.findById({ userRequestId: "u1", commentId: "c1" });
    await controller.findByQuery({ userRequestId: "u1", query: {} as any });
    await controller.update({ userId: "u1", commentId: "c1", dto: {} as any });
    await controller.remove({ userId: "u1", commentId: "c1" });

    expect(commentService.create).toHaveBeenCalled();
    expect(queryService.findById).toHaveBeenCalledWith("u1", "c1");
  });
});
