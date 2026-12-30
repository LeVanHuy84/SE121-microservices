import "reflect-metadata";
import { PostController } from "./post.controller";

describe("PostController", () => {
  it("delegates all post TCP patterns to query and command services", async () => {
    const postQuery = {
      findById: jest.fn().mockResolvedValue({}),
      getMyPosts: jest.fn().mockResolvedValue({ data: [] }),
      getUserPosts: jest.fn().mockResolvedValue({ data: [] }),
      getGroupPost: jest.fn().mockResolvedValue({ data: [] }),
      getPostBatch: jest.fn().mockResolvedValue([]),
      getPostEditHistories: jest.fn().mockResolvedValue([]),
    };
    const postCommand = {
      create: jest.fn().mockResolvedValue({}),
      update: jest.fn().mockResolvedValue({}),
      remove: jest.fn().mockResolvedValue(true),
    };
    const controller = new PostController(postQuery as any, postCommand as any);

    await controller.create({ userId: "u1", createPostDTO: {} as any });
    await controller.findById({ currentUserId: "u1", postId: "p1" });
    await controller.getMyPosts({ currentUserId: "u1", query: {} as any });
    await controller.findPostsByUserId({
      userId: "u2",
      currentUserId: "u1",
      pagination: {} as any,
    });
    await controller.getGroupPosts({
      groupId: "g1",
      currentUserId: "u1",
      pagination: {} as any,
    });
    await controller.updatePost({
      userId: "u1",
      postId: "p1",
      updatePostDTO: {},
    });
    await controller.remove({ id: "p1", userId: "u1" });
    await controller.getPostsBatch({ currentUserId: "u1", postIds: ["p1"] });
    await controller.getPostEditHistories({ userId: "u1", postId: "p1" });

    expect(postCommand.create).toHaveBeenCalled();
    expect(postCommand.update).toHaveBeenCalled();
    expect(postCommand.remove).toHaveBeenCalledWith("u1", "p1");
    expect(postQuery.getPostBatch).toHaveBeenCalledWith("u1", ["p1"]);
  });
});
