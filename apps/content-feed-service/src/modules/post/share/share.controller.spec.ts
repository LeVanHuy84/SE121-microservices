import "reflect-metadata";
import { ShareController } from "./share.controller";

describe("ShareController", () => {
  it("delegates all share TCP patterns", async () => {
    const commandService = {
      sharePost: jest.fn().mockResolvedValue({}),
      update: jest.fn().mockResolvedValue({}),
      remove: jest.fn().mockResolvedValue(true),
    };
    const queryService = {
      findById: jest.fn().mockResolvedValue({}),
      getMyShares: jest.fn().mockResolvedValue({ data: [] }),
      getUserShares: jest.fn().mockResolvedValue({ data: [] }),
      findSharesByPostId: jest.fn().mockResolvedValue({ data: [] }),
    };
    const controller = new ShareController(
      commandService as any,
      queryService as any,
    );

    await controller.sharePost({ userId: "u1", dto: {} as any });
    await controller.update({ userId: "u1", shareId: "s1", dto: {} as any });
    await controller.findById({ userId: "u1", shareId: "s1" });
    await controller.getMyPosts({ currentUserId: "u1", query: {} as any });
    await controller.findPostsByUserId({
      userId: "u2",
      currentUserId: "u1",
      pagination: {} as any,
    });
    await controller.findSharesByPostId({
      currentUserId: "u1",
      postId: "p1",
      pagination: {} as any,
    });
    await controller.remove({ userId: "u1", shareId: "s1" });

    expect(commandService.sharePost).toHaveBeenCalled();
    expect(commandService.remove).toHaveBeenCalledWith("u1", "s1");
    expect(queryService.findSharesByPostId).toHaveBeenCalledWith(
      "u1",
      "p1",
      {},
    );
  });
});
