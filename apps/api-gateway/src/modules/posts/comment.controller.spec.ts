import "reflect-metadata";
import { of, firstValueFrom } from "rxjs";
import { CommentController } from "./comment.controller";

describe("CommentController", () => {
  let client: any;
  let controller: CommentController;

  beforeEach(() => {
    client = { send: jest.fn(() => of({ ok: true })) };
    controller = new CommentController(client);
  });

  it("delegates all comment endpoints", async () => {
    expect(await firstValueFrom(controller.create({} as any, "u1"))).toEqual({
      ok: true,
    });
    expect(
      await firstValueFrom(controller.findByQuery("u1", {} as any)),
    ).toEqual({ ok: true });
    expect(await firstValueFrom(controller.findById("u1", "c1"))).toEqual({
      ok: true,
    });
    expect(
      await firstValueFrom(controller.update("u1", "c1", {} as any)),
    ).toEqual({ ok: true });
    expect(await firstValueFrom(controller.remove("u1", "c1"))).toEqual({
      ok: true,
    });
  });
});
