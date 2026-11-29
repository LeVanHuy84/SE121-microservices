import { RpcException } from "@nestjs/microservices";
import { Test, TestingModule } from "@nestjs/testing";
import { getRepositoryToken } from "@nestjs/typeorm";
import {
  MediaPurpose,
  MediaResourceType,
  MediaStatus,
  MediaVisibility,
} from "@repo/dtos";
import { CloudinaryService } from "../cloudinary/cloudinary.service";
import { Media } from "../entities/media.entity";
import { MediaService } from "./media.service";

describe("MediaService", () => {
  let service: MediaService;
  let cloudinaryMock: {
    signUploadParams: jest.Mock;
    verifyUploadSignature: jest.Mock;
    generateSignedDeliveryUrl: jest.Mock;
    generateVideoThumbnail: jest.Mock;
    deleteResourcesBatch: jest.Mock;
    generatePrivateDownloadUrl: jest.Mock;
  };
  let mediaRepo: {
    create: jest.Mock;
    save: jest.Mock;
    findOne: jest.Mock;
    find: jest.Mock;
    delete: jest.Mock;
  };

  beforeEach(async () => {
    mediaRepo = {
      create: jest.fn((data) => ({ id: "media-1", ...data })),
      save: jest.fn(async (entity) => entity),
      findOne: jest.fn(),
      find: jest.fn(),
      delete: jest.fn(),
    };

    cloudinaryMock = {
      signUploadParams: jest.fn().mockReturnValue({
        signature: "sig-1",
        apiKey: "key-1",
        cloudName: "cloud-1",
      }),
      verifyUploadSignature: jest.fn().mockReturnValue(true),
      generateSignedDeliveryUrl: jest
        .fn()
        .mockReturnValue("https://res.cloudinary.com/signed"),
      generateVideoThumbnail: jest
        .fn()
        .mockReturnValue("https://res.cloudinary.com/poster.jpg"),
      deleteResourcesBatch: jest.fn().mockResolvedValue([]),
      generatePrivateDownloadUrl: jest
        .fn()
        .mockReturnValue("https://api.cloudinary.com/download"),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MediaService,
        { provide: CloudinaryService, useValue: cloudinaryMock },
        { provide: getRepositoryToken(Media), useValue: mediaRepo },
      ],
    }).compile();

    service = module.get<MediaService>(MediaService);
  });

  it("createUploadSignature rejects unsupported MIME type and oversized files", async () => {
    await expect(
      service.createUploadSignature("user-1", {
        purpose: MediaPurpose.USER_COVER,
        fileName: "doc.pdf",
        mimeType: "application/pdf",
        size: 1024,
      }),
    ).rejects.toThrow(RpcException);

    await expect(
      service.createUploadSignature("user-1", {
        purpose: MediaPurpose.USER_COVER,
        fileName: "big.webp",
        mimeType: "image/webp",
        size: 3 * 1024 * 1024,
      }),
    ).rejects.toThrow(RpcException);
  });

  it("createUploadSignature rejects videos longer than 60 seconds", async () => {
    await expect(
      service.createUploadSignature("user-1", {
        purpose: MediaPurpose.POST_MEDIA,
        fileName: "clip.mp4",
        mimeType: "video/mp4",
        size: 5 * 1024 * 1024,
        duration: 61,
      }),
    ).rejects.toThrow(RpcException);
  });

  it("createUploadSignature stores PENDING ledger entry and returns signed ticket", async () => {
    const res = await service.createUploadSignature("user-1", {
      purpose: MediaPurpose.CHAT_MEDIA,
      fileName: "photo.webp",
      mimeType: "image/webp",
      size: 200_000,
    });

    expect(res.type).toBe("authenticated");
    expect(res.resourceType).toBe(MediaResourceType.IMAGE);
    expect(res.publicId).toContain("/CHAT_MEDIA/user-1/");
    expect(mediaRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        ownerId: "user-1",
        status: MediaStatus.PENDING,
        visibility: MediaVisibility.AUTHENTICATED,
      }),
    );
  });

  it("confirmUpload rejects mismatched ownerId or invalid signature", async () => {
    mediaRepo.findOne.mockResolvedValue({
      id: "m1",
      publicId: "dev/POST_MEDIA/user-1/abc",
      ownerId: "user-1",
      resourceType: MediaResourceType.IMAGE,
      visibility: MediaVisibility.PUBLIC,
      type: "image",
      status: MediaStatus.PENDING,
    });

    await expect(
      service.confirmUpload("user-2", {
        publicId: "dev/POST_MEDIA/user-1/abc",
        version: 1,
        signature: "sig",
        bytes: 1000,
      }),
    ).rejects.toThrow(RpcException);

    cloudinaryMock.verifyUploadSignature.mockReturnValueOnce(false);
    await expect(
      service.confirmUpload("user-1", {
        publicId: "dev/POST_MEDIA/user-1/abc",
        version: 1,
        signature: "bad-sig",
        bytes: 1000,
      }),
    ).rejects.toThrow(RpcException);
  });

  it("abandonUploads deletes only PENDING/UPLOADED records owned by caller", async () => {
    mediaRepo.find.mockResolvedValue([
      {
        id: "m1",
        publicId: "p1",
        ownerId: "user-1",
        resourceType: MediaResourceType.IMAGE,
        visibility: MediaVisibility.PUBLIC,
        status: MediaStatus.UPLOADED,
      },
    ]);

    const res = await service.abandonUploads("user-1", ["p1"]);

    expect(res.deletedCount).toBe(1);
    expect(cloudinaryMock.deleteResourcesBatch).toHaveBeenCalledWith(
      ["p1"],
      MediaResourceType.IMAGE,
      MediaVisibility.PUBLIC,
    );
    expect(mediaRepo.delete).toHaveBeenCalled();
  });

  it("createDownloadUrl rejects non-raw resources", async () => {
    mediaRepo.findOne.mockResolvedValue({
      id: "m1",
      publicId: "p1",
      resourceType: MediaResourceType.IMAGE,
    });

    await expect(service.createDownloadUrl("p1")).rejects.toThrow(RpcException);
  });
});
