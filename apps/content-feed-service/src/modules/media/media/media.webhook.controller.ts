import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  Logger,
  Post,
  type RawBodyRequest,
  Req,
  UnauthorizedException,
} from "@nestjs/common";
import type { Request } from "express";
import { CloudinaryService } from "../cloudinary/cloudinary.service";
import { MediaService } from "./media.service";

type CloudinaryWebhookPayload = {
  public_id?: string;
  secure_url?: string;
  url?: string;
  resource_type?: "image" | "video" | "raw";
  format?: string;
  bytes?: number;
  width?: number;
  height?: number;
  duration?: number;
  created_at?: string;
  notification_type?: string;
  timestamp?: number | string;
  signature?: string;
};

@Controller("webhook")
export class MediaWebhookController {
  private readonly logger = new Logger(MediaWebhookController.name);

  constructor(
    private readonly mediaService: MediaService,
    private readonly cloudinary: CloudinaryService,
  ) {}

  @Post("cloudinary")
  async handleCloudinary(
    @Req() req: RawBodyRequest<Request>,
    @Body() body: CloudinaryWebhookPayload,
    @Headers("x-cld-signature") signature?: string,
    @Headers("x-cld-timestamp") timestamp?: string,
  ) {
    const rawBody = req.rawBody ? req.rawBody.toString("utf8") : "";
    if (
      !signature ||
      !timestamp ||
      !this.cloudinary.verifyWebhookSignature(rawBody, timestamp, signature)
    ) {
      this.logger.warn(
        `Rejected webhook with invalid signature for publicId=${body?.public_id ?? "unknown"}`,
      );
      throw new UnauthorizedException("Invalid Cloudinary webhook signature");
    }

    this.logger.log(
      `Webhook received publicId=${body?.public_id ?? "missing"} ` +
        `type=${body?.resource_type ?? "unknown"} ` +
        `notif=${body?.notification_type ?? "unknown"}`,
    );

    if (!body?.public_id) {
      this.logger.warn("Webhook missing public_id");
      throw new BadRequestException("Missing public_id");
    }

    if (body.notification_type && body.notification_type !== "upload") {
      this.logger.log(`Ignoring notification_type=${body.notification_type}`);
      return { ignored: true };
    }

    const url = body.secure_url || body.url;
    if (!url) {
      this.logger.warn(`Webhook missing url publicId=${body.public_id}`);
      throw new BadRequestException("Missing url");
    }

    const media = await this.mediaService.upsertFromWebhook({
      publicId: body.public_id,
      url,
      resourceType: body.resource_type,
      format: body.format,
      size: body.bytes,
      width: body.width,
      height: body.height,
      duration: body.duration ? Math.round(body.duration) : undefined,
      createdAt: body.created_at ? new Date(body.created_at) : undefined,
    });

    if (!media) {
      return { ignored: true, reason: "unknown_public_id" };
    }

    this.logger.log(
      `Webhook reconciled mediaId=${media.id} publicId=${media.publicId}`,
    );
    return { id: media.id, publicId: media.publicId };
  }
}
