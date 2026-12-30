import "reflect-metadata";
import { BadRequestException, UnauthorizedException } from "@nestjs/common";
import { MediaWebhookController } from "./media.webhook.controller";

describe("MediaWebhookController", () => {
  const createDeps = () => {
    const mediaService = { upsertFromWebhook: jest.fn() };
    const cloudinary = {
      verifyWebhookSignature: jest.fn().mockReturnValue(true),
    };
    const controller = new MediaWebhookController(
      mediaService as any,
      cloudinary as any,
    );
    return { controller, mediaService, cloudinary };
  };

  it("rejects invalid signature, missing public_id, and missing url", async () => {
    const { controller, cloudinary } = createDeps();
    const req = { rawBody: Buffer.from("{}") } as any;

    cloudinary.verifyWebhookSignature.mockReturnValueOnce(false);
    await expect(
      controller.handleCloudinary(req, {}, "sig", "ts"),
    ).rejects.toThrow(UnauthorizedException);

    await expect(
      controller.handleCloudinary(req, {}, "sig", "ts"),
    ).rejects.toThrow(BadRequestException);

    await expect(
      controller.handleCloudinary(req, { public_id: "p1" }, "sig", "ts"),
    ).rejects.toThrow(BadRequestException);
  });

  it("ignores non-upload notifications and unknown public_ids, reconciles valid uploads", async () => {
    const { controller, mediaService } = createDeps();
    const req = { rawBody: Buffer.from("{}") } as any;

    expect(
      await controller.handleCloudinary(
        req,
        { public_id: "p1", notification_type: "delete" },
        "sig",
        "ts",
      ),
    ).toEqual({ ignored: true });

    mediaService.upsertFromWebhook.mockResolvedValueOnce(null);
    expect(
      await controller.handleCloudinary(
        req,
        { public_id: "p1", secure_url: "https://cdn/1.png" },
        "sig",
        "ts",
      ),
    ).toEqual({ ignored: true, reason: "unknown_public_id" });

    mediaService.upsertFromWebhook.mockResolvedValueOnce({
      id: "m1",
      publicId: "p1",
    });
    expect(
      await controller.handleCloudinary(
        req,
        { public_id: "p1", secure_url: "https://cdn/1.png", duration: 12.6 },
        "sig",
        "ts",
      ),
    ).toEqual({ id: "m1", publicId: "p1" });
  });
});
