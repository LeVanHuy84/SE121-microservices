import "reflect-metadata";
import { of, firstValueFrom } from "rxjs";
import { PostController } from "./post.controller";

describe("PostController", () => {
  let client: any;
  let controller: PostController;

  beforeEach(() => {
    client = { send: jest.fn(() => of({ ok: true })) };
    controller = new PostController(client);
  });

  it("delegates all post endpoints", async () => {
    expect(
      await firstValueFrom(controller.create({ content: "hi" } as any, "u1")),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(controller.findByUserId("u2", {} as any, "u1")),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(controller.getMyPosts({} as any, "u1")),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(controller.getPostEditHistories("p1", "u1")),
    ).toEqual({ ok: true });
    expect(await firstValueFrom(controller.findById("p1", "u1"))).toEqual({
      ok: true,
    });
    expect(
      await firstValueFrom(controller.update("p1", { content: "u" }, "u1")),
    ).toEqual({ ok: true });
    expect(await firstValueFrom(controller.remove("p1", "u1"))).toEqual({
      ok: true,
    });
  });
});
