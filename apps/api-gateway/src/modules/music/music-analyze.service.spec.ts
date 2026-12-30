import "reflect-metadata";
import { HttpException, ServiceUnavailableException } from "@nestjs/common";
import axios from "axios";
import { MusicAnalyzeService } from "./music-analyze.service";

jest.mock("axios");
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe("MusicAnalyzeService", () => {
  let configService: any;
  let service: MusicAnalyzeService;

  beforeEach(() => {
    jest.clearAllMocks();
    configService = {
      get: jest.fn((key: string) => {
        if (key === "AI_CHATBOT_SERVICE_URL") return "http://ai:4006";
        if (key === "AI_CHATBOT_INTERNAL_KEY") return "secret-key";
        return undefined;
      }),
    };
    service = new MusicAnalyzeService(configService);
  });

  it("rejects empty url with 400", async () => {
    await expect(service.analyzeMusic("")).rejects.toThrow(HttpException);
  });

  it("posts url to AI chatbot service and returns data", async () => {
    const postSpy = jest
      .spyOn(mockedAxios, "post")
      .mockResolvedValueOnce({ data: { mood: "calm" } } as any);
    const res = await service.analyzeMusic("https://cdn/song.mp3");
    expect(res).toEqual({ mood: "calm" });
    expect(postSpy).toHaveBeenCalledWith(
      "http://ai:4006/musics/analyze",
      { url: "https://cdn/song.mp3" },
      expect.objectContaining({ headers: { "x-internal-key": "secret-key" } }),
    );
  });

  it("maps axios errors to HttpException and opens circuit breaker after threshold", async () => {
    mockedAxios.isAxiosError.mockReturnValue(true);
    mockedAxios.post.mockRejectedValue({
      isAxiosError: true,
      response: { status: 502, data: { detail: "Bad gateway" } },
      message: "err",
    });

    await expect(service.analyzeMusic("https://cdn/1.mp3")).rejects.toThrow(
      "Bad gateway",
    );
    await expect(service.analyzeMusic("https://cdn/2.mp3")).rejects.toThrow(
      "Bad gateway",
    );
    await expect(service.analyzeMusic("https://cdn/3.mp3")).rejects.toThrow(
      "Bad gateway",
    );
    await expect(service.analyzeMusic("https://cdn/4.mp3")).rejects.toThrow(
      ServiceUnavailableException,
    );
  });
});
