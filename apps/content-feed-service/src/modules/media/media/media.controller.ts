import { Controller } from "@nestjs/common";
import { Payload } from "@nestjs/microservices";
import { TcpMessagePattern } from "@repo/common";
import {
  ConfirmMediaUploadDTO,
  CreateUploadSignatureRequestDTO,
} from "@repo/dtos";
import { MediaService } from "./media.service";

@Controller()
export class MediaController {
  constructor(private readonly mediaService: MediaService) {}

  @TcpMessagePattern("media.createUploadSignature")
  async createUploadSignature(
    @Payload()
    data: {
      ownerId: string;
      dto: CreateUploadSignatureRequestDTO;
    },
  ) {
    return this.mediaService.createUploadSignature(data.ownerId, data.dto);
  }

  @TcpMessagePattern("media.confirmUpload")
  async confirmUpload(
    @Payload()
    data: {
      ownerId: string;
      dto: ConfirmMediaUploadDTO;
    },
  ) {
    return this.mediaService.confirmUpload(data.ownerId, data.dto);
  }

  @TcpMessagePattern("media.abandonUpload")
  async abandonUpload(
    @Payload()
    data: {
      ownerId: string;
      publicIds: string[];
    },
  ) {
    return this.mediaService.abandonUploads(data.ownerId, data.publicIds);
  }

  @TcpMessagePattern("media.createDownloadUrl")
  async createDownloadUrl(
    @Payload()
    data: {
      publicId: string;
      ttlSeconds?: number;
    },
  ) {
    return this.mediaService.createDownloadUrl(data.publicId, data.ttlSeconds);
  }

  @TcpMessagePattern("media.attachByUrls")
  async attachByUrls(
    @Payload()
    data: {
      urls: string[];
      contentId?: string;
    },
  ) {
    return this.mediaService.attachMediaByUrls(data.urls, data.contentId);
  }
}
