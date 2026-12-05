import { getRedisConnectionToken } from "@nestjs-modules/ioredis";
import { Test, TestingModule } from "@nestjs/testing";
import { getRepositoryToken } from "@nestjs/typeorm";
import { MediaResourceType, MediaVisibility } from "@repo/dtos";
import { CloudinaryService } from "../cloudinary/cloudinary.service";
import { Media, MediaStatus } from "../entities/media.entity";
import { MediaCleanupService } from "./media.cleanup.service";

describe("MediaCleanupService", () => {
  let service: MediaCleanupService;
  let cloudinaryMock: { deleteResourcesBatch: jest.Mock };
  let redis: { set: jest.Mock; eval: jest.Mock };
  let mediaRepo: { find: jest.Mock; delete: jest.Mock };

  beforeEach(async () => {
    mediaRepo = {
      find: jest.fn().mockResolvedValue([]),
      delete: jest.fn(),
    };
    redis = {
      set: jest.fn().mockResolvedValue("OK"),
      eval: jest.fn().mockResolvedValue(1),
    };
    cloudinaryMock = {
      deleteResourcesBatch: jest.fn().mockResolvedValue([]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MediaCleanupService,
        { provide: getRepositoryToken(Media), useValue: mediaRepo },
        { provide: CloudinaryService, useValue: cloudinaryMock },
        { provide: getRedisConnectionToken(), useValue: redis },
      ],
    }).compile();

    service = module.get<MediaCleanupService>(MediaCleanupService);
  });

  it("skips execution when distributed lock is already held", async () => {
    redis.set.mockResolvedValueOnce(null);

    await service.cleanupOrphanedMedia();

    expect(mediaRepo.find).not.toHaveBeenCalled();
    expect(redis.eval).not.toHaveBeenCalled();
  });

  it("groups expired orphans by (resourceType, visibility), batch-deletes, and releases lock", async () => {
    mediaRepo.find.mockResolvedValue([
      {
        id: "1",
        publicId: "img-1",
        resourceType: MediaResourceType.IMAGE,
        visibility: MediaVisibility.PUBLIC,
        status: MediaStatus.PENDING,
      },
      {
        id: "2",
        publicId: "raw-1",
        resourceType: MediaResourceType.RAW,
        visibility: MediaVisibility.AUTHENTICATED,
        status: MediaStatus.UPLOADED,
      },
    ]);

    await service.cleanupOrphanedMedia();

    expect(cloudinaryMock.deleteResourcesBatch).toHaveBeenCalledTimes(2);
    expect(cloudinaryMock.deleteResourcesBatch).toHaveBeenCalledWith(
      ["img-1"],
      MediaResourceType.IMAGE,
      MediaVisibility.PUBLIC,
    );
    expect(cloudinaryMock.deleteResourcesBatch).toHaveBeenCalledWith(
      ["raw-1"],
      MediaResourceType.RAW,
      MediaVisibility.AUTHENTICATED,
    );
    expect(mediaRepo.delete).toHaveBeenCalledTimes(2);
    expect(redis.eval).toHaveBeenCalledTimes(1);
  });
});
