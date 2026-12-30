import { Test, TestingModule } from "@nestjs/testing";
import { UserPreferenceService } from "./user-preference.service";
import { getModelToken } from "@nestjs/mongoose";
import { UserPreference } from "../mongo/schema/user-preference.schema";

describe("UserPreferenceService", () => {
  let service: UserPreferenceService;
  let mockModel: any;
  let mockRedis: any;
  let mockMulti: any;

  beforeEach(async () => {
    mockMulti = {
      incr: jest.fn().mockReturnThis(),
      decr: jest.fn().mockReturnThis(),
      expire: jest.fn().mockReturnThis(),
      del: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([
        [null, 1],
        [null, 1],
      ]),
    };

    mockModel = {
      findOne: jest.fn(),
      findOneAndUpdate: jest.fn(),
    };

    mockRedis = {
      get: jest.fn(),
      set: jest.fn(),
      multi: jest.fn().mockReturnValue(mockMulti),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UserPreferenceService,
        {
          provide: getModelToken(UserPreference.name),
          useValue: mockModel,
        },
        {
          provide: "default_IORedisModuleConnectionToken",
          useValue: mockRedis,
        },
      ],
    }).compile();

    service = module.get<UserPreferenceService>(UserPreferenceService);
  });

  it("should be defined", () => {
    expect(service).toBeDefined();
  });

  it("returns cached preferences on hit", async () => {
    const cached = { userId: "u1", settings: { pushMentions: false } };
    mockRedis.get.mockResolvedValueOnce(JSON.stringify(cached));
    expect(await service.getUserPreferences("u1")).toEqual(cached);
    expect(mockModel.findOne).not.toHaveBeenCalled();
  });

  it("loads preferences from DB or defaults on cache miss", async () => {
    mockRedis.get.mockResolvedValueOnce(null);
    mockModel.findOne.mockReturnValueOnce({
      lean: jest.fn().mockResolvedValueOnce({
        userId: "u1",
        settings: { pushMessages: false },
      }),
    });
    expect((await service.getUserPreferences("u1")).settings.pushMessages).toBe(
      false,
    );
    expect(mockRedis.set).toHaveBeenCalled();

    mockRedis.get.mockResolvedValueOnce(null);
    mockModel.findOne.mockReturnValueOnce({
      lean: jest.fn().mockResolvedValueOnce(null),
    });
    const def = await service.getUserPreferences("u2");
    expect(def.limits.dailyLimit).toBe(100);
    expect(def.settings.doNotDisturb.enabled).toBe(false);
  });

  it("updates nested preferences and caches result", async () => {
    mockModel.findOneAndUpdate.mockResolvedValueOnce({
      userId: "u1",
      ok: true,
    });
    const res = await service.setUserPreferences("u1", {
      limits: { dailyLimit: 50 },
      settings: {
        pushMentions: true,
        pushMessages: false,
        pushGroupMessages: true,
        pushFriendRequests: false,
        doNotDisturb: { enabled: true, from: "23:00", to: "06:00" },
      },
    } as any);
    expect(res).toEqual({ userId: "u1", ok: true });
    expect(mockRedis.set).toHaveBeenCalled();
  });

  it("reserves, checks daily/burst limits, and releases notification slots", async () => {
    expect(await service.checkAndIncrementDailyLimit("u1", 5)).toBe(true);

    mockMulti.exec.mockResolvedValueOnce([
      [null, 10],
      [null, 1],
    ]);
    expect(
      await service.reserveNotificationSlot("u1", "chat", {
        dailyLimit: 5,
        burstLimit: 10,
      }),
    ).toEqual({
      allowed: false,
      reason: "daily",
      dailyCount: 10,
      burstCount: 1,
    });

    mockMulti.exec.mockResolvedValueOnce([
      [null, 2],
      [null, 11],
    ]);
    expect(
      await service.reserveNotificationSlot("u1", "chat", {
        dailyLimit: 10,
        burstLimit: 10,
      }),
    ).toEqual({
      allowed: false,
      reason: "burst",
      dailyCount: 2,
      burstCount: 11,
    });

    mockMulti.exec.mockResolvedValueOnce([
      [null, 0],
      [null, 0],
    ]);
    await service.releaseNotificationSlot("u1", "chat");
    expect(mockMulti.del).toHaveBeenCalledTimes(2);
  });
});
