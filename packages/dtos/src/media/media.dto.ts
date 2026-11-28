import { Expose } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import {
  MAX_VIDEO_DURATION_SECONDS,
  MediaPurpose,
  MediaResourceType,
  MediaType,
  MediaVisibility,
} from '../common';

export enum MediaStatus {
  PENDING = 'PENDING',
  UPLOADED = 'UPLOADED',
  ATTACHED = 'ATTACHED',
  DELETED = 'DELETED',
  FAILED = 'FAILED',
}

export class CreateUploadSignatureRequestDTO {
  @IsEnum(MediaPurpose)
  purpose: MediaPurpose;

  @IsString()
  @IsNotEmpty()
  fileName: string;

  @IsString()
  @IsNotEmpty()
  mimeType: string;

  @IsInt()
  @Min(1)
  size: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_VIDEO_DURATION_SECONDS)
  duration?: number;

  @IsOptional()
  @IsEnum(MediaVisibility)
  visibility?: MediaVisibility;
}

export class UploadSignatureResponseDTO {
  @Expose()
  signature: string;

  @Expose()
  timestamp: number;

  @Expose()
  publicId: string;

  @Expose()
  resourceType: MediaResourceType;

  @Expose()
  type: 'upload' | 'authenticated';

  @Expose()
  apiKey: string;

  @Expose()
  cloudName: string;

  @Expose()
  overwrite: boolean;
}

export class ConfirmMediaUploadDTO {
  @IsString()
  @IsNotEmpty()
  publicId: string;

  @IsInt()
  @Min(1)
  version: number;

  @IsString()
  @IsNotEmpty()
  signature: string;

  @IsOptional()
  @IsString()
  secureUrl?: string;

  @IsOptional()
  @IsString()
  url?: string;

  @IsInt()
  @Min(1)
  bytes: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  width?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  height?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  duration?: number;

  @IsOptional()
  @IsString()
  format?: string;

  @IsOptional()
  @IsString()
  fileName?: string;

  @IsOptional()
  @IsString()
  mimeType?: string;
}

export class AbandonMediaUploadDTO {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  publicIds: string[];
}

export class CreateDownloadUrlRequestDTO {
  @IsString()
  @IsNotEmpty()
  publicId: string;

  @IsOptional()
  @IsString()
  conversationId?: string;
}

export class DownloadUrlResponseDTO {
  @Expose()
  downloadUrl: string;

  @Expose()
  expiresAt: string;
}

export class MediaDTO {
  @Expose()
  @IsString()
  publicId: string;

  @Expose()
  @IsString()
  url: string;

  @Expose()
  @IsEnum(MediaType)
  type: MediaType;

  @Expose()
  @IsEnum(MediaResourceType)
  resourceType: MediaResourceType;

  @Expose()
  @IsEnum(MediaVisibility)
  visibility: MediaVisibility;

  @Expose()
  @IsOptional()
  @IsEnum(MediaPurpose)
  purpose?: MediaPurpose;

  @Expose()
  @IsOptional()
  @IsString()
  fileName?: string;

  @Expose()
  @IsOptional()
  @IsString()
  mimeType?: string;

  @Expose()
  @IsOptional()
  @IsInt()
  size?: number;

  @Expose()
  @IsOptional()
  @IsInt()
  width?: number;

  @Expose()
  @IsOptional()
  @IsInt()
  height?: number;

  @Expose()
  @IsOptional()
  @IsInt()
  duration?: number;

  @Expose()
  @IsOptional()
  @IsString()
  thumbnailUrl?: string;

  @Expose()
  @IsEnum(MediaStatus)
  status: MediaStatus;
}
