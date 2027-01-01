import { HttpStatus, Injectable, Logger } from "@nestjs/common";
import { RpcException } from "@nestjs/microservices";
import { InjectRepository } from "@nestjs/typeorm";
import {
  ConfirmMediaUploadDTO,
  CreateUploadSignatureRequestDTO,
  DownloadUrlResponseDTO,
  MEDIA_PURPOSE_LIMITS,
  MediaDTO,
  MediaResourceType,
  MediaStatus,
  MediaType as SharedMediaType,
  MediaVisibility,
  UploadSignatureResponseDTO,
} from "@repo/dtos";
import { randomUUID } from "crypto";
import { In, Repository } from "typeorm";
import { CloudinaryService } from "../cloudinary/cloudinary.service";
import { Media, MediaType } from "../entities/media.entity";

type WebhookMediaInput = {
  publicId: string;
  url?: string;
  type?: MediaType;
  fileName?: string;
  mimeType?: string;
  format?: string;
  size?: number;
  width?: number;
  height?: number;
  duration?: number;
  thumbnailUrl?: string;
  resourceType?: "image" | "video" | "raw";
  createdAt?: Date;
};

@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);
  private readonly audioFormats = new Set([
    "mp3",
    "m4a",
    "aac",
    "wav",
    "ogg",
    "oga",
    "flac",
    "webm",
  ]);

  constructor(
    private readonly cloudinary: CloudinaryService,
    @InjectRepository(Media)
    private readonly mediaRepo: Repository<Media>,
  ) {}

  private normalizeMediaType(
    inputType?: MediaType,
    mimeType?: string,
    format?: string,
    resourceType?: "image" | "video" | "raw",
  ): MediaType {
    if (inputType) {
      return inputType;
    }

    const lowerMime = mimeType?.toLowerCase();
    if (lowerMime?.startsWith("image/")) {
      return "image";
    }
    if (lowerMime?.startsWith("audio/")) {
      return "audio";
    }
    if (lowerMime?.startsWith("video/")) {
      return "video";
    }
    if (resourceType === "raw") {
      return "file";
    }
    if (resourceType === "image") {
      return "image";
    }
    if (resourceType === "video") {
      return this.audioFormats.has((format || "").toLowerCase())
        ? "audio"
        : "video";
    }

    return "file";
  }

  private toCloudinaryResourceType(type: MediaType): MediaResourceType {
    switch (type) {
      case "image":
        return MediaResourceType.IMAGE;
      case "video":
      case "audio":
        return MediaResourceType.VIDEO;
      case "file":
      default:
        return MediaResourceType.RAW;
    }
  }

  private toMediaDTO(media: Media): MediaDTO {
    return {
      publicId: media.publicId,
      url: media.url || "",
      type: media.type as SharedMediaType,
      resourceType: media.resourceType,
      visibility: media.visibility,
      purpose: media.purpose,
      fileName: media.fileName,
      mimeType: media.mimeType,
      size: media.size,
      width: media.width,
      height: media.height,
      duration: media.duration,
      thumbnailUrl: media.thumbnailUrl,
      status: media.status,
    };
  }

  async createUploadSignature(
    ownerId: string,
    dto: CreateUploadSignatureRequestDTO,
  ): Promise<UploadSignatureResponseDTO> {
    if (!ownerId) {
      throw new RpcException({
        statusCode: HttpStatus.BAD_REQUEST,
        message: "ownerId is required",
      });
    }

    const rule = MEDIA_PURPOSE_LIMITS[dto.purpose];
    if (!rule) {
      throw new RpcException({
        statusCode: HttpStatus.BAD_REQUEST,
        message: `Unsupported media purpose: ${dto.purpose}`,
      });
    }

    const normalizedMime = dto.mimeType.trim().toLowerCase();
    const mediaType = this.normalizeMediaType(undefined, normalizedMime);

    if (!rule.allowedMediaTypes.includes(mediaType as SharedMediaType)) {
      throw new RpcException({
        statusCode: HttpStatus.BAD_REQUEST,
        message: `Media type '${mediaType}' is not allowed for purpose ${dto.purpose}`,
      });
    }

    if (!rule.allowedMimeTypes.includes(normalizedMime)) {
      throw new RpcException({
        statusCode: HttpStatus.BAD_REQUEST,
        message: `Unsupported MIME type '${dto.mimeType}' for purpose ${dto.purpose}`,
      });
    }

    const maxBytes =
      rule.maxBytesByType?.[mediaType as SharedMediaType] ?? rule.maxBytes;
    if (dto.size > maxBytes) {
      throw new RpcException({
        statusCode: HttpStatus.BAD_REQUEST,
        message: `File exceeds the ${dto.purpose} (${mediaType}) limit of ${maxBytes} bytes`,
      });
    }

    if (
      mediaType === "video" &&
      rule.maxDurationSeconds !== undefined &&
      dto.duration !== undefined &&
      dto.duration > rule.maxDurationSeconds
    ) {
      throw new RpcException({
        statusCode: HttpStatus.BAD_REQUEST,
        message: `Video duration exceeds the limit of ${rule.maxDurationSeconds} seconds`,
      });
    }

    const envPrefix = process.env.NODE_ENV === "production" ? "prod" : "dev";
    const resourceType = this.toCloudinaryResourceType(mediaType);
    const rawExtMatch = dto.fileName?.trim().match(/\.([a-zA-Z0-9]{1,10})$/);
    const rawExt =
      resourceType === MediaResourceType.RAW && rawExtMatch
        ? `.${rawExtMatch[1].toLowerCase()}`
        : "";
    const publicId = `${envPrefix}/${dto.purpose}/${ownerId}/${randomUUID()}${rawExt}`;
    const visibility = dto.visibility ?? rule.defaultVisibility;
    const deliveryType =
      visibility === MediaVisibility.AUTHENTICATED ? "authenticated" : "upload";
    const timestamp = Math.floor(Date.now() / 1000);
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);

    const media = this.mediaRepo.create({
      publicId,
      ownerId,
      purpose: dto.purpose,
      visibility,
      resourceType,
      type: mediaType,
      fileName: dto.fileName,
      mimeType: normalizedMime,
      size: dto.size,
      duration: dto.duration,
      status: MediaStatus.PENDING,
      expiresAt,
    });
    await this.mediaRepo.save(media);

    const { signature, apiKey, cloudName } = this.cloudinary.signUploadParams({
      overwrite: "false",
      public_id: publicId,
      timestamp,
      type: deliveryType,
    });

    return {
      signature,
      timestamp,
      publicId,
      resourceType,
      type: deliveryType,
      apiKey,
      cloudName,
      overwrite: false,
    };
  }

  async confirmUpload(
    ownerId: string,
    dto: ConfirmMediaUploadDTO,
  ): Promise<MediaDTO> {
    const media = await this.mediaRepo.findOne({
      where: { publicId: dto.publicId },
    });

    if (!media) {
      throw new RpcException({
        statusCode: HttpStatus.NOT_FOUND,
        message: "Media record not found",
      });
    }

    if (media.ownerId !== ownerId) {
      throw new RpcException({
        statusCode: HttpStatus.FORBIDDEN,
        message: "Forbidden: media does not belong to user",
      });
    }

    const isSignatureValid = this.cloudinary.verifyUploadSignature(
      dto.publicId,
      dto.version,
      dto.signature,
    );
    if (!isSignatureValid) {
      throw new RpcException({
        statusCode: HttpStatus.BAD_REQUEST,
        message: "Invalid Cloudinary upload signature",
      });
    }

    const resolvedUrl =
      media.visibility === MediaVisibility.AUTHENTICATED
        ? this.cloudinary.generateSignedDeliveryUrl(
            media.publicId,
            media.resourceType,
            media.visibility,
          )
        : dto.secureUrl ||
          dto.url ||
          this.cloudinary.generateSignedDeliveryUrl(
            media.publicId,
            media.resourceType,
            media.visibility,
          );

    media.url = resolvedUrl;
    media.size = dto.bytes ?? media.size;
    media.width = dto.width ?? media.width;
    media.height = dto.height ?? media.height;
    media.duration =
      typeof dto.duration === "number"
        ? Math.round(dto.duration)
        : media.duration;
    media.format = dto.format ?? media.format;
    media.fileName = dto.fileName ?? media.fileName;
    media.mimeType = dto.mimeType ?? media.mimeType;

    if (media.type === "video" && !media.thumbnailUrl) {
      media.thumbnailUrl = this.cloudinary.generateVideoThumbnail(
        media.publicId,
        media.visibility,
      );
    }

    if (media.status !== MediaStatus.ATTACHED) {
      media.status = MediaStatus.UPLOADED;
    }

    const saved = await this.mediaRepo.save(media);
    return this.toMediaDTO(saved);
  }

  async abandonUploads(
    ownerId: string,
    publicIds: string[],
  ): Promise<{ deletedCount: number }> {
    if (!publicIds.length) {
      return { deletedCount: 0 };
    }

    const candidates = await this.mediaRepo.find({
      where: {
        publicId: In(publicIds),
        ownerId,
        status: In([MediaStatus.PENDING, MediaStatus.UPLOADED]),
      },
    });

    if (!candidates.length) {
      return { deletedCount: 0 };
    }

    const grouped = new Map<
      string,
      {
        resourceType: MediaResourceType;
        visibility: MediaVisibility;
        ids: string[];
        publicIds: string[];
      }
    >();

    for (const item of candidates) {
      const key = `${item.resourceType}:${item.visibility}`;
      const existing = grouped.get(key);
      if (existing) {
        existing.ids.push(item.id);
        existing.publicIds.push(item.publicId);
      } else {
        grouped.set(key, {
          resourceType: item.resourceType,
          visibility: item.visibility,
          ids: [item.id],
          publicIds: [item.publicId],
        });
      }
    }

    for (const group of grouped.values()) {
      await this.cloudinary.deleteResourcesBatch(
        group.publicIds,
        group.resourceType,
        group.visibility,
      );
      await this.mediaRepo.delete({ id: In(group.ids) });
    }

    return { deletedCount: candidates.length };
  }

  async createDownloadUrl(
    publicId: string,
    ttlSeconds = 1800,
  ): Promise<DownloadUrlResponseDTO> {
    const media = await this.mediaRepo.findOne({
      where: { publicId },
    });

    if (!media) {
      throw new RpcException({
        statusCode: HttpStatus.NOT_FOUND,
        message: "Media record not found",
      });
    }

    if (media.resourceType !== MediaResourceType.RAW) {
      throw new RpcException({
        statusCode: HttpStatus.BAD_REQUEST,
        message: "Download URL is only available for raw files",
      });
    }

    const rawFormat =
      media.format || media.fileName?.split(".").pop()?.toLowerCase() || "";
    const format =
      rawFormat && media.publicId.toLowerCase().endsWith(`.${rawFormat}`)
        ? ""
        : rawFormat;
    const downloadUrl = this.cloudinary.generatePrivateDownloadUrl(
      media.publicId,
      format,
      MediaResourceType.RAW,
      ttlSeconds,
    );

    return {
      downloadUrl,
      expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
    };
  }

  async upsertFromWebhook(input: WebhookMediaInput) {
    const existing = await this.mediaRepo.findOne({
      where: { publicId: input.publicId },
    });

    if (!existing) {
      this.logger.warn(
        `Ignoring webhook for unknown media publicId=${input.publicId}`,
      );
      return null;
    }

    const normalizedType = this.normalizeMediaType(
      input.type,
      input.mimeType,
      input.format,
      input.resourceType,
    );

    existing.url =
      existing.visibility === MediaVisibility.AUTHENTICATED
        ? this.cloudinary.generateSignedDeliveryUrl(
            existing.publicId,
            existing.resourceType,
            existing.visibility,
          )
        : (input.url ?? existing.url);
    existing.type = normalizedType;
    existing.fileName = input.fileName ?? existing.fileName;
    existing.mimeType = input.mimeType ?? existing.mimeType;
    existing.format = input.format ?? existing.format;
    existing.size = input.size ?? existing.size;
    existing.width = input.width ?? existing.width;
    existing.height = input.height ?? existing.height;
    existing.duration = input.duration ?? existing.duration;
    existing.thumbnailUrl =
      input.thumbnailUrl ??
      existing.thumbnailUrl ??
      (normalizedType === "video"
        ? this.cloudinary.generateVideoThumbnail(
            existing.publicId,
            existing.visibility,
          )
        : undefined);

    if (existing.status === MediaStatus.PENDING) {
      existing.status = existing.contentId
        ? MediaStatus.ATTACHED
        : MediaStatus.UPLOADED;
    }

    return this.mediaRepo.save(existing);
  }

  private extractCloudinaryPublicId(url?: string): string | null {
    if (!url) return null;
    try {
      const parsed = new URL(url);
      if (!parsed.hostname.endsWith("res.cloudinary.com")) {
        return null;
      }
      const match = parsed.pathname.match(
        /\/(?:image|video|raw)\/upload\/(?:v\d+\/)?(.+)$/,
      );
      if (!match?.[1]) return null;
      const isRaw = parsed.pathname.includes("/raw/upload/");
      return isRaw ? match[1] : match[1].replace(/\.[^/.]+$/, "");
    } catch {
      return null;
    }
  }

  async attachMediaByUrls(
    urls: string[],
    contentId?: string,
  ): Promise<{ attached: number }> {
    const publicIds = Array.from(
      new Set(
        (urls || [])
          .map((u) => this.extractCloudinaryPublicId(u))
          .filter((id): id is string => Boolean(id)),
      ),
    );
    if (!publicIds.length) {
      return { attached: 0 };
    }

    const result = await this.mediaRepo
      .createQueryBuilder()
      .update(Media)
      .set({
        status: MediaStatus.ATTACHED,
        expiresAt: null as any,
        ...(contentId ? { contentId } : {}),
      })
      .where("publicId IN (:...publicIds)", { publicIds })
      .andWhere("status IN (:...statuses)", {
        statuses: [MediaStatus.PENDING, MediaStatus.UPLOADED],
      })
      .execute();

    return { attached: result.affected ?? 0 };
  }
}
