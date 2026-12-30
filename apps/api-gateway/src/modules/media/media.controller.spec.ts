import "reflect-metadata";
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
} from "@nestjs/common";
import { MediaPurpose, SystemRole } from "@repo/dtos";
import { of, firstValueFrom, throwError } from "rxjs";
import { MediaController } from "./media.controller";

describe("MediaController", () => {
  let contentFeedClient: any;
  let chatClient: any;
  let redis: any;
  let controller: MediaController;

  beforeEach(() => {
    contentFeedClient = { send: jest.fn(() => of({ ok: true })) };
    chatClient = { send: jest.fn() };
    redis = {
      incr: jest.fn().mockResolvedValue(1),
      expire: jest.fn().mockResolvedValue(1),
      get: jest.fn().mockResolvedValue("0"),
      incrby: jest.fn().mockResolvedValue(1024),
    };
    controller = new MediaController(contentFeedClient, chatClient, redis);
  });

  it("rejects non-admin uploading music media", async () => {
    await expect(
      controller.createUploadSignature(
        "u1",
        { purpose: MediaPurpose.MUSIC_AUDIO, size: 1024 } as any,
        { user: { role: SystemRole.USER } },
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it("enforces signature rate limit and daily byte quota", async () => {
    redis.incr.mockResolvedValueOnce(31);
    await expect(
      controller.createUploadSignature(
        "u1",
        { purpose: MediaPurpose.POST_IMAGE, size: 1024 } as any,
        { user: { role: SystemRole.USER } },
      ),
    ).rejects.toThrow(HttpException);

    redis.incr.mockResolvedValueOnce(1);
    redis.get.mockResolvedValueOnce(String(200 * 1024 * 1024));
    await expect(
      controller.createUploadSignature(
        "u1",
        { purpose: MediaPurpose.POST_IMAGE, size: 10 } as any,
        { user: { role: SystemRole.USER } },
      ),
    ).rejects.toThrow(HttpException);
  });

  it("creates upload signature and records daily quota usage for normal user", async () => {
    const res = await controller.createUploadSignature(
      "u1",
      { purpose: MediaPurpose.POST_IMAGE, size: 1024 } as any,
      { user: { role: SystemRole.USER } },
    );
    expect(res).toEqual({ ok: true });
    expect(redis.incrby).toHaveBeenCalled();
  });

  it("proxies confirmUpload and abandonUpload", async () => {
    expect(
      await firstValueFrom(controller.confirmUpload("u1", {} as any)),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(
        controller.abandonUpload("u1", { publicIds: ["a"] } as any),
      ),
    ).toEqual({ ok: true });
  });

  it("validates conversation access before creating download url", async () => {
    await expect(
      controller.createDownloadUrl("u1", { publicId: "f1" } as any),
    ).rejects.toThrow(BadRequestException);

    chatClient.send.mockReturnValueOnce(of(null));
    await expect(
      controller.createDownloadUrl("u1", {
        publicId: "f1",
        conversationId: "c1",
      } as any),
    ).rejects.toThrow(ForbiddenException);

    chatClient.send.mockReturnValueOnce(
      throwError(() => new Error("forbidden")),
    );
    await expect(
      controller.createDownloadUrl("u1", {
        publicId: "f1",
        conversationId: "c1",
      } as any),
    ).rejects.toThrow(ForbiddenException);

    chatClient.send.mockReturnValueOnce(of({ id: "c1" }));
    expect(
      await controller.createDownloadUrl("u1", {
        publicId: "f1",
        conversationId: "c1",
      } as any),
    ).toEqual({ ok: true });
  });
});
