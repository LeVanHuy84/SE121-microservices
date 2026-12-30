import "reflect-metadata";
import { of, firstValueFrom } from "rxjs";
import { GroupPostController } from "./group-post.controller";

describe("GroupPostController", () => {
  let client: any;
  let controller: GroupPostController;

  beforeEach(() => {
    client = { send: jest.fn(() => of({ ok: true })) };
    controller = new GroupPostController(client);
  });

  it("delegates group post list, create, approve, and reject", async () => {
    expect(
      await firstValueFrom(controller.getGroupPosts("g1", "u1", {} as any)),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(controller.create("g1", {} as any, "u1")),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(
        controller.approvePostInGroup("p1", "g1", "mod", "approve"),
      ),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(
        controller.approvePostInGroup("p1", "g1", "mod", "reject"),
      ),
    ).toEqual({ ok: true });
    expect(client.send).toHaveBeenCalledWith("approve_post_in_group", {
      userId: "mod",
      groupId: "g1",
      postId: "p1",
    });
    expect(client.send).toHaveBeenCalledWith("reject_post_in_group", {
      userId: "mod",
      groupId: "g1",
      postId: "p1",
    });
  });
});
