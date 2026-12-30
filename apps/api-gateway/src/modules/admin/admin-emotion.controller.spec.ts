import "reflect-metadata";
import { of } from "rxjs";
import { AdminEmotionController } from "./admin-emotion.controller";

describe("AdminEmotionController", () => {
  let client: any;
  let controller: AdminEmotionController;

  beforeEach(() => {
    client = { send: jest.fn(() => of({ ok: true })) };
    controller = new AdminEmotionController(client);
  });

  it("delegates all admin emotion endpoints", async () => {
    expect(await controller.getDashboardOverview()).toEqual({ ok: true });
    expect(await controller.getDashboardCharts({ from: "2026-12-01" })).toEqual(
      { ok: true },
    );
    expect(await controller.listFeedbacks({})).toEqual({ ok: true });
    expect(await controller.feedbackAccuracy()).toEqual({ ok: true });
  });
});
