import { Injectable } from "@nestjs/common";
import { MediaResourceType, MediaVisibility } from "@repo/dtos";
import { v2 as cloudinary } from "cloudinary";
import * as crypto from "crypto";

@Injectable()
export class CloudinaryService {
  private getCredentials() {
    const cfg = cloudinary.config();
    return {
      cloudName: String(cfg.cloud_name || process.env.CLOUDINARY_NAME || ""),
      apiKey: String(cfg.api_key || process.env.CLOUDINARY_API_KEY || ""),
      apiSecret: String(
        cfg.api_secret || process.env.CLOUDINARY_API_SECRET || "",
      ),
    };
  }

  private toDeliveryType(
    visibility: MediaVisibility = MediaVisibility.PUBLIC,
  ): "upload" | "authenticated" {
    return visibility === MediaVisibility.AUTHENTICATED
      ? "authenticated"
      : "upload";
  }

  signUploadParams(params: Record<string, string | number | boolean>) {
    const { cloudName, apiKey, apiSecret } = this.getCredentials();
    if (!apiSecret || !apiKey || !cloudName) {
      throw new Error("Cloudinary credentials are not configured");
    }

    const signature = cloudinary.utils.api_sign_request(params, apiSecret);
    return {
      signature,
      apiKey,
      cloudName,
    };
  }

  verifyUploadSignature(
    publicId: string,
    version: number,
    signature: string,
  ): boolean {
    const { apiSecret } = this.getCredentials();
    if (!apiSecret || !publicId || !version || !signature) {
      return false;
    }

    const payload = `public_id=${publicId}&version=${version}${apiSecret}`;
    const expected = crypto.createHash("sha1").update(payload).digest("hex");

    const expectedBuf = Buffer.from(expected, "utf8");
    const actualBuf = Buffer.from(signature, "utf8");
    if (expectedBuf.length !== actualBuf.length) {
      return false;
    }

    return crypto.timingSafeEqual(expectedBuf, actualBuf);
  }

  verifyWebhookSignature(
    rawBody: string,
    timestamp: string | number,
    signature: string,
    validForSeconds = 7200,
  ): boolean {
    if (!rawBody || !timestamp || !signature) {
      return false;
    }

    try {
      const numericTimestamp =
        typeof timestamp === "number" ? timestamp : Number(timestamp);
      if (!Number.isFinite(numericTimestamp)) {
        return false;
      }

      return cloudinary.utils.verifyNotificationSignature(
        rawBody,
        numericTimestamp,
        signature,
        validForSeconds,
      );
    } catch {
      return false;
    }
  }

  generateImageUrl(
    publicId: string,
    opts: { w?: number; h?: number; crop?: string } = {},
    visibility: MediaVisibility = MediaVisibility.PUBLIC,
  ) {
    return this.generateSignedDeliveryUrl(
      publicId,
      MediaResourceType.IMAGE,
      visibility,
      opts.w || opts.h
        ? { width: opts.w, height: opts.h, crop: opts.crop || "fill" }
        : undefined,
    );
  }

  generateSignedDeliveryUrl(
    publicId: string,
    resourceType: MediaResourceType,
    visibility: MediaVisibility = MediaVisibility.PUBLIC,
    transformation?: Record<string, unknown>,
  ): string {
    const isAuthenticated = visibility === MediaVisibility.AUTHENTICATED;
    return cloudinary.url(publicId, {
      resource_type: resourceType,
      type: this.toDeliveryType(visibility),
      sign_url: isAuthenticated,
      secure: true,
      ...(transformation ? { transformation: [transformation] } : {}),
    });
  }

  generatePrivateDownloadUrl(
    publicId: string,
    format: string,
    resourceType: MediaResourceType = MediaResourceType.RAW,
    ttlSeconds = 1800,
  ): string {
    const expiresAt = Math.floor(Date.now() / 1000) + ttlSeconds;
    return cloudinary.utils.private_download_url(publicId, format || "", {
      resource_type: resourceType,
      type: "authenticated",
      expires_at: expiresAt,
      attachment: true,
    });
  }

  generateVideoThumbnail(
    publicId: string,
    visibility: MediaVisibility = MediaVisibility.PUBLIC,
    opts: { w?: number; h?: number; start_offset?: string } = {},
  ) {
    const isAuthenticated = visibility === MediaVisibility.AUTHENTICATED;
    return cloudinary.url(publicId, {
      resource_type: "video",
      type: this.toDeliveryType(visibility),
      sign_url: isAuthenticated,
      format: "jpg",
      secure: true,
      transformation: [
        {
          ...(opts.w ? { width: opts.w } : {}),
          ...(opts.h ? { height: opts.h } : {}),
          ...(opts.w || opts.h ? { crop: "fill" } : {}),
          start_offset: opts.start_offset || "1",
          quality: "auto",
        },
      ],
    });
  }

  async deleteFile(
    publicId: string,
    resourceType: "image" | "video" | "raw" = "image",
    visibility: MediaVisibility = MediaVisibility.PUBLIC,
  ) {
    return cloudinary.uploader.destroy(publicId, {
      resource_type: resourceType,
      type: this.toDeliveryType(visibility),
      invalidate: true,
    });
  }

  async deleteResourcesBatch(
    publicIds: string[],
    resourceType: "image" | "video" | "raw",
    visibility: MediaVisibility = MediaVisibility.PUBLIC,
  ) {
    if (!publicIds.length) {
      return [];
    }

    const results: unknown[] = [];
    const batchSize = 100;
    for (let i = 0; i < publicIds.length; i += batchSize) {
      const chunk = publicIds.slice(i, i + batchSize);
      const res = await cloudinary.api.delete_resources(chunk, {
        resource_type: resourceType,
        type: this.toDeliveryType(visibility),
        invalidate: true,
      });
      results.push(res);
    }

    return results;
  }
}
