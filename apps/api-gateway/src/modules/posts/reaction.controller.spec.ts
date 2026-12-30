import "reflect-metadata";
import { of, firstValueFrom } from "rxjs";
import { ReactionController } from "./reaction.controller";

describe("ReactionController", () => {
  let client: any;
  let controller: ReactionController;

  beforeEach(() => {
    client = { send: jest.fn(() => of({ ok: true })) };
    controller = new ReactionController(client);
  });

  it("delegates react, disReact, and getReactions", async () => {
    expect(await firstValueFrom(controller.react("u1", {} as any))).toEqual({
      ok: true,
    });
    expect(await firstValueFrom(controller.disReact("u1", {} as any))).toEqual({
      ok: true,
    });
    expect(await controller.getReactions({} as any)).toEqual({ ok: true });
  });
});
