import { Test, TestingModule } from "@nestjs/testing";
import { getRepositoryToken } from "@nestjs/typeorm";
import { MediaResourceType, MediaVisibility } from "@repo/dtos";
import { CloudinaryService } from "../cloudinary/cloudinary.service";
import { Media, MediaStatus } from "../entities/media.entity";
import { MediaConsumerService } from "./media-consumer.service";

describe("MediaConsumerService", () => {
  let service: MediaConsumerService;
  let cloudinaryMock: { deleteResourcesBatch: jest.Mock };
  let mediaRepo: {
    find: jest.Mock;
    save: jest.Mock;
    delete: jest.Mock;
  };

  beforeEach(async () => {
    mediaRepo = {
      find: jest.fn(),
      save: jest.fn(async (items) => items),
      delete: jest.fn(),
    };

    cloudinaryMock = {
      deleteResourcesBatch: jest.fn().mockResolvedValue([]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MediaConsumerService,
        { provide: CloudinaryService, useValue: cloudinaryMock },
        { provide: getRepositoryToken(Media), useValue: mediaRepo },
      ],
    }).compile();

    service = module.get<MediaConsumerService>(MediaConsumerService);
  });

  it("assignContentId skips unknown publicIds and mismatched ownerId", async () => {
    mediaRepo.find.mockResolvedValue([
      {
        id: "m1",
        publicId: "p-owned",
        ownerId: "user-1",
        status: MediaStatus.UPLOADED,
      },
      {
        id: "m2",
        publicId: "p-other",
        ownerId: "user-2",
        status: MediaStatus.UPLOADED,
      },
    ]);

    await service.assignContentId("post-1", "user-1", [
      { publicId: "p-owned" },
      { publicId: "p-other" },
      { publicId: "p-unknown" },
    ]);

    expect(mediaRepo.save).toHaveBeenCalledTimes(1);
    expect(mediaRepo.save).toHaveBeenCalledWith([
      expect.objectContaining({
        publicId: "p-owned",
        contentId: "post-1",
        status: MediaStatus.ATTACHED,
      }),
    ]);
  });

  it("deleteMedia blocks unauthorized ownerId unless isAdminOverride is true, and uses DB resourceType", async () => {
    mediaRepo.find.mockResolvedValue([
      {
        id: "m1",
        publicId: "vid-1",
        ownerId: "user-2",
        resourceType: MediaResourceType.VIDEO,
        visibility: MediaVisibility.AUTHENTICATED,
      },
    ]);

    await service.deleteMedia([{ publicId: "vid-1" }], "user-1", false);
    expect(cloudinaryMock.deleteResourcesBatch).not.toHaveBeenCalled();

    await service.deleteMedia([{ publicId: "vid-1" }], "admin-1", true);
    expect(cloudinaryMock.deleteResourcesBatch).toHaveBeenCalledWith(
      ["vid-1"],
      MediaResourceType.VIDEO,
      MediaVisibility.AUTHENTICATED,
    );
    expect(mediaRepo.delete).toHaveBeenCalled();
  });
});
