import "reflect-metadata";
import { EmotionTimeWindow, TargetType } from "@repo/dtos";
import { of, firstValueFrom } from "rxjs";
import { EmotionController } from "./emotion.controller";

describe("EmotionController", () => {
  let client: any;
  let controller: EmotionController;

  beforeEach(() => {
    client = { send: jest.fn(() => of({ ok: true })) };
    controller = new EmotionController(client);
  });

  it("delegates all emotion dashboard, intervention, and feedback routes", async () => {
    expect(await controller.getUserInterventionHistory("u1", 10)).toEqual({
      ok: true,
    });
    expect(await controller.getUserInterventionHistory("u1")).toEqual({
      ok: true,
    });
    expect(await controller.getUserInterventionById("u1", "i1")).toEqual({
      ok: true,
    });
    expect(
      await firstValueFrom(await controller.getEmotionDashboardSummary("u1")),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(
        await controller.getEmotionDashboardTrend(
          "u1",
          EmotionTimeWindow.ONE_DAY,
        ),
      ),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(
        await controller.getEmotionDashboardDistribution(
          "u1",
          EmotionTimeWindow.SEVEN_DAYS,
        ),
      ),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(await controller.getEmotionDashboardInsights("u1")),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(
        await controller.getEmotionHistory("u1", { limit: 10 }),
      ),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(
        await controller.getEmotionAnalysis("u1", TargetType.POST, "p1"),
      ),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(await controller.submitFeedback("u1", {} as any)),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(
        await controller.getFeedbackByTarget("u1", TargetType.POST, "p1"),
      ),
    ).toEqual({ ok: true });
  });
});
