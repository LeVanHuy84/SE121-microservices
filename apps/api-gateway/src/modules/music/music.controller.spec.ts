import "reflect-metadata";
import { of, firstValueFrom } from "rxjs";
import { MusicController } from "./music.controller";

describe("MusicController", () => {
  let client: any;
  let musicAnalyzeService: any;
  let controller: MusicController;

  beforeEach(() => {
    client = { send: jest.fn(() => of({ ok: true })) };
    musicAnalyzeService = {
      analyzeMusic: jest.fn().mockResolvedValue({ mood: "calm" }),
    };
    controller = new MusicController(client, musicAnalyzeService);
  });

  it("delegates all music endpoints", async () => {
    expect(
      await firstValueFrom(controller.getMusicRecommendations("u1", {} as any)),
    ).toEqual({ ok: true });
    expect(await controller.analyzeMusic({ url: "https://x.mp3" })).toEqual({
      mood: "calm",
    });
    expect(
      await firstValueFrom(controller.createMusicFeature({} as any)),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(controller.updateMusicFeature("m1", {} as any)),
    ).toEqual({ ok: true });
    expect(await firstValueFrom(controller.deleteMusicFeature("m1"))).toEqual({
      ok: true,
    });
    expect(await firstValueFrom(controller.getMusicFeature("m1"))).toEqual({
      ok: true,
    });
    expect(
      await firstValueFrom(controller.listMusicFeatures({} as any)),
    ).toEqual({ ok: true });
  });
});
