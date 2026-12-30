import "reflect-metadata";
import { of, firstValueFrom } from "rxjs";
import { FeedController } from "./feed.controller";

describe("FeedController", () => {
  let client: any;
  let controller: FeedController;

  beforeEach(() => {
    client = { send: jest.fn(() => of({ ok: true })), emit: jest.fn() };
    controller = new FeedController(client);
  });

  it("delegates trending, my-feed, and viewFeed", async () => {
    expect(
      await firstValueFrom(controller.getTrendingFeed({} as any, "u1")),
    ).toEqual({ ok: true });
    expect(await firstValueFrom(controller.getMyFeed("u1", {} as any))).toEqual(
      { ok: true },
    );
    controller.viewFeed(["i1", "i2"]);
    expect(client.emit).toHaveBeenCalledWith("view_feed", ["i1", "i2"]);
  });
});
