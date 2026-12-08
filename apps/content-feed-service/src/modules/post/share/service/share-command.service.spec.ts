import { Test, TestingModule } from "@nestjs/testing";
import { getRepositoryToken } from "@nestjs/typeorm";
import { RpcException } from "@nestjs/microservices";
import { DataSource } from "typeorm";
import { Audience, CreateShareDTO } from "@repo/dtos";
import { ShareCommandService } from "./share-command.service";
import { ShareCacheService } from "./share-cache.service";
import { Share } from "src/entities/share.entity";
import { Post } from "src/entities/post.entity";
import { StatsBufferService } from "src/modules/stats/stats.buffer.service";
import { RecentActivityBufferService } from "src/modules/event/recent-activity.buffer.service";
import { OutboxService } from "src/modules/event/outbox.service";
import { UserClientService } from "../../client/user-client.service";

describe("ShareCommandService", () => {
  let service: ShareCommandService;
  let mockManager: any;

  beforeEach(async () => {
    const queryBuilderMock = {
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    mockManager = {
      findOne: jest.fn(),
      create: jest.fn((_entity, values) => ({ ...values })),
      save: jest.fn(async (entity) => ({
        id: entity.id || "share-uuid-1",
        createdAt: new Date("2026-01-01T00:00:00Z"),
        ...entity,
      })),
      getRepository: jest.fn(() => ({
        createQueryBuilder: jest.fn(() => queryBuilderMock),
      })),
    };

    const mockShareRepo = {
      manager: {
        transaction: jest.fn(async (cb) => cb(mockManager)),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ShareCommandService,
        {
          provide: getRepositoryToken(Share),
          useValue: mockShareRepo,
        },
        {
          provide: ShareCacheService,
          useValue: { removeCache: jest.fn() },
        },
        {
          provide: StatsBufferService,
          useValue: { updateStat: jest.fn().mockResolvedValue(undefined) },
        },
        {
          provide: RecentActivityBufferService,
          useValue: {},
        },
        {
          provide: DataSource,
          useValue: { transaction: jest.fn(async (cb) => cb(mockManager)) },
        },
        {
          provide: OutboxService,
          useValue: {
            createUserActivityEvent: jest
              .fn()
              .mockResolvedValue({ id: "outbox-activity" }),
          },
        },
        {
          provide: UserClientService,
          useValue: {
            getUserInfo: jest.fn().mockResolvedValue({
              firstName: "A",
              lastName: "Nguyen",
              avatarUrl: "https://example.com/avatar.png",
            }),
          },
        },
      ],
    }).compile();

    service = module.get<ShareCommandService>(ShareCommandService);
  });

  it("should reject sharing user's own post", async () => {
    mockManager.findOne.mockResolvedValue({
      id: "post-1",
      userId: "user-1",
      audience: Audience.PUBLIC,
      content: "My post",
      postGroupInfo: null,
    } as Partial<Post>);

    const dto: CreateShareDTO = {
      postId: "post-1",
      content: "Sharing my own post",
      audience: Audience.PUBLIC,
    };

    await expect(service.sharePost("user-1", dto)).rejects.toThrow(
      RpcException,
    );
    await expect(service.sharePost("user-1", dto)).rejects.toMatchObject({
      error: {
        statusCode: 400,
        message: "Cannot share your own post",
      },
    });
    expect(mockManager.save).not.toHaveBeenCalled();
  });

  it("should allow sharing another user's public post", async () => {
    mockManager.findOne.mockResolvedValue({
      id: "post-1",
      userId: "user-2",
      audience: Audience.PUBLIC,
      content: "Other user's post",
      postGroupInfo: null,
    } as Partial<Post>);

    const dto: CreateShareDTO = {
      postId: "post-1",
      content: "Great post!",
      audience: Audience.PUBLIC,
    };

    const result = await service.sharePost("user-1", dto);

    expect(result).toBeDefined();
    expect(result.id).toBe("share-uuid-1");
    expect(mockManager.save).toHaveBeenCalled();
  });
});
