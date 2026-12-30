import { Test, TestingModule } from "@nestjs/testing";
import { getRedisConnectionToken } from "@nestjs-modules/ioredis";
import { ModerationAction, RiskHintLevel } from "@repo/dtos";
import { TrendingService } from "./trending.service";
import { SnapshotRepository } from "../../mongo/repository/snapshot.repository";
import { EmotionFeatureService } from "../../ranking/services/emotion-feature.service";
import { ScoreCombinerService } from "../../ranking/services/score-combiner.service";
import { FeedInterleaverService } from "./feed-interleaver.service";
import { FeedHydrationService } from "./feed-hydration.service";
import { PersonalFeedHelper } from "../helpers/personal-feed.helper";

function toZsetReply(items: { postId: string; score: number }[]): string[] {
  const flat: string[] = [];
  for (const item of items) {
    flat.push(item.postId, String(item.score));
  }
  return flat;
}

function buildRankHash(
  authorId = "author-1",
  overrides: Record<string, string> = {},
): Record<string, string> {
  return {
    label: "joy",
    scores: JSON.stringify({ joy: 0.9, neutral: 0.1 }),
    confidence: "0.9",
    dominantScene: "daily",
    riskHintLevel: RiskHintLevel.NONE,
    mentalHealthRiskLevel: "none",
    authorId,
    moderationAction: ModerationAction.ALLOW,
    needsMentalSupport: "false",
    ...overrides,
  };
}

describe("TrendingService - Repeat Suppression, Soft Reset & Exploration Jitter", () => {
  let service: TrendingService;
  let mockRedis: any;
  let mockPipeline: any;
  let mockSnapshotRepo: any;
  let mockEmotionService: any;
  let mockCombiner: any;
  let mockInterleaverService: any;
  let mockHydrationService: any;

  beforeEach(async () => {
    mockPipeline = {
      hgetall: jest.fn().mockReturnThis(),
      zadd: jest.fn().mockReturnThis(),
      zremrangebyrank: jest.fn().mockReturnThis(),
      expire: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([]),
    };

    mockRedis = {
      zrange: jest.fn().mockResolvedValue([]),
      zrevrangebyscore: jest.fn().mockResolvedValue([]),
      zcard: jest.fn().mockResolvedValue(0),
      zremrangebyrank: jest.fn().mockResolvedValue(0),
      del: jest.fn().mockResolvedValue(1),
      llen: jest.fn().mockResolvedValue(0),
      lrange: jest.fn().mockResolvedValue([]),
      rpush: jest.fn().mockResolvedValue(1),
      expire: jest.fn().mockResolvedValue(1),
      hgetall: jest.fn().mockResolvedValue({}),
      hset: jest.fn().mockResolvedValue(1),
      pipeline: jest.fn(() => mockPipeline),
    };

    mockSnapshotRepo = {
      findPostsForRanking: jest.fn().mockResolvedValue([]),
    };

    mockEmotionService = {
      getEmotionFeatures: jest.fn().mockResolvedValue({
        riskScore: 0.1,
        recentNegativityScore: 0.1,
        negativeRatio7d: 0.1,
        emotionVolatility7d: 0.1,
        emotionMomentum: 0,
        userEmotionPreference: {},
      }),
      calcDistress: jest.fn().mockReturnValue(0.1),
      calcEmotionScore: jest.fn().mockReturnValue(0.5),
    };

    mockCombiner = {
      normalizeBaseScore: jest.fn((score: number) => score / 100),
      combine: jest.fn(({ base }: { base: number }) => base / 100),
    };

    mockInterleaverService = {
      maybeInterleaveSafeSpaceCard: jest.fn((_userId, items) =>
        Promise.resolve(items),
      ),
    };

    mockHydrationService = {
      hydratePostPage: jest.fn((ids: string[]) =>
        Promise.resolve(
          ids.map((id) => ({
            id,
            postId: id,
            type: "POST",
            item: { postId: id },
          })),
        ),
      ),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TrendingService,
        {
          provide: getRedisConnectionToken(),
          useValue: mockRedis,
        },
        { provide: SnapshotRepository, useValue: mockSnapshotRepo },
        { provide: EmotionFeatureService, useValue: mockEmotionService },
        { provide: ScoreCombinerService, useValue: mockCombiner },
        { provide: FeedInterleaverService, useValue: mockInterleaverService },
        { provide: FeedHydrationService, useValue: mockHydrationService },
      ],
    }).compile();

    service = module.get<TrendingService>(TrendingService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("should exclude already-seen posts on new session and mark returned Page 1 posts as seen with TTL & cap", async () => {
    jest.spyOn(Math, "random").mockReturnValue(0);

    const userId = "user-repeat-1";
    const zsetItems = [
      { postId: "post-1", score: 100 },
      { postId: "post-2", score: 90 },
      { postId: "post-3", score: 80 },
      { postId: "post-4", score: 70 },
    ];

    // User already saw post-1 and post-2 in an earlier session
    mockRedis.zrange.mockResolvedValueOnce(["post-1", "post-2"]);
    mockRedis.zrevrangebyscore.mockResolvedValueOnce(toZsetReply(zsetItems));

    // Rank pipeline exec for the 2 unseen candidates (post-3, post-4)
    mockPipeline.exec
      .mockResolvedValueOnce([
        [null, buildRankHash("author-3")],
        [null, buildRankHash("author-4")],
      ])
      .mockResolvedValueOnce([]); // markPostsAsSeen pipeline exec

    const res = await service.getTrendingPosts({ limit: 2 }, userId);

    const ids = res.data.map((d) => d.id);
    expect(ids).toEqual(["post-3", "post-4"]);

    // Verify seen history was read
    expect(mockRedis.zrange).toHaveBeenCalledWith(
      `trending:seen:${userId}`,
      0,
      -1,
    );

    // Verify returned Page 1 posts were recorded in trending:seen:{userId}
    expect(mockPipeline.zadd).toHaveBeenCalledWith(
      `trending:seen:${userId}`,
      expect.any(Number),
      "post-3",
      expect.any(Number),
      "post-4",
    );
    expect(mockPipeline.zremrangebyrank).toHaveBeenCalledWith(
      `trending:seen:${userId}`,
      0,
      -501,
    );
    expect(mockPipeline.expire).toHaveBeenCalledWith(
      `trending:seen:${userId}`,
      6 * 60 * 60,
    );
  });

  it("should mark subsequent session page posts as seen when paginating with cursor", async () => {
    const userId = "user-repeat-2";
    const sessionId = "session-abc";
    const cursor = PersonalFeedHelper.encodeSessionCursor(sessionId, 2);

    mockRedis.llen.mockResolvedValueOnce(4);
    mockRedis.hgetall.mockResolvedValueOnce({
      zsetKey: "post:score",
      mainEmotion: "",
      zsetOffset: "4",
      exhausted: "true",
    });
    mockRedis.lrange.mockResolvedValueOnce(["post-3", "post-4"]);

    const res = await service.getTrendingPosts({ limit: 2, cursor }, userId);

    expect(res.data.map((d) => d.id)).toEqual(["post-3", "post-4"]);
    expect(res.hasNextPage).toBe(false);
    expect(mockPipeline.zadd).toHaveBeenCalledWith(
      `trending:seen:${userId}`,
      expect.any(Number),
      "post-3",
      expect.any(Number),
      "post-4",
    );
    expect(mockPipeline.expire).toHaveBeenCalledWith(
      `trending:seen:${userId}`,
      6 * 60 * 60,
    );
  });

  it("should filter out both current session IDs and seenIds during Two-Tier Infinite Discovery", async () => {
    jest.spyOn(Math, "random").mockReturnValue(0);

    const userId = "user-discovery-1";
    const sessionId = "session-discovery";
    const cursor = PersonalFeedHelper.encodeSessionCursor(sessionId, 2);

    // Session currently has 2 items (post-1, post-2), not exhausted
    mockRedis.llen.mockResolvedValueOnce(2);
    mockRedis.hgetall.mockResolvedValueOnce({
      zsetKey: "post:score",
      mainEmotion: "",
      zsetOffset: "2",
      exhausted: "false",
    });
    // First lrange gets currentIds in session, second gets sliced page
    mockRedis.lrange
      .mockResolvedValueOnce(["post-1", "post-2"])
      .mockResolvedValueOnce(["post-4"]);

    // User already saw post-3 in a previous session
    mockRedis.zrange.mockResolvedValueOnce(["post-3"]);

    // Next batch from ZSET includes post-2 (in session), post-3 (already seen), post-4 (fresh)
    mockRedis.zrevrangebyscore.mockResolvedValueOnce(
      toZsetReply([
        { postId: "post-2", score: 85 },
        { postId: "post-3", score: 80 },
        { postId: "post-4", score: 75 },
      ]),
    );

    mockPipeline.exec
      .mockResolvedValueOnce([[null, buildRankHash("author-4")]])
      .mockResolvedValueOnce([]);

    const res = await service.getTrendingPosts({ limit: 2, cursor }, userId);

    // Only post-4 should be appended to the session and returned
    expect(mockRedis.rpush).toHaveBeenCalledWith(
      `trending:session:${sessionId}`,
      "post-4",
    );
    expect(res.data.map((d) => d.id)).toEqual(["post-4"]);
  });

  it("should soft-reset seen history keeping recent posts when user exhausts catalog (totalSeen > limit)", async () => {
    jest.spyOn(Math, "random").mockReturnValue(0);

    const userId = "user-exhausted-partial";
    const allPosts = [
      { postId: "post-1", score: 100 },
      { postId: "post-2", score: 90 },
      { postId: "post-3", score: 80 },
      { postId: "post-4", score: 70 },
    ];

    // First read: user has seen all 4 posts
    // After soft reset (limit=2, totalSeen=4 => keepCount = min(2, floor(4/2)) = 2):
    // post-3 and post-4 stay seen, post-1 and post-2 are eligible again
    mockRedis.zrange
      .mockResolvedValueOnce(["post-1", "post-2", "post-3", "post-4"])
      .mockResolvedValueOnce(["post-3", "post-4"]);

    mockRedis.zcard.mockResolvedValueOnce(4);

    // Both initial scan and retry scan return the 4 posts (< BATCH_SIZE => exhausted)
    mockRedis.zrevrangebyscore
      .mockResolvedValueOnce(toZsetReply(allPosts))
      .mockResolvedValueOnce(toZsetReply(allPosts));

    mockPipeline.exec
      .mockResolvedValueOnce([
        [null, buildRankHash("author-1")],
        [null, buildRankHash("author-2")],
      ])
      .mockResolvedValueOnce([]);

    const res = await service.getTrendingPosts({ limit: 2 }, userId);

    expect(mockRedis.zremrangebyrank).toHaveBeenCalledWith(
      `trending:seen:${userId}`,
      0,
      -3, // -(keepCount + 1) = -(2 + 1) = -3
    );
    expect(mockRedis.del).not.toHaveBeenCalled();
    expect(res.data.map((d) => d.id)).toEqual(["post-1", "post-2"]);
  });

  it("should clear all seen history when totalSeen <= limit and catalog is exhausted", async () => {
    jest.spyOn(Math, "random").mockReturnValue(0);

    const userId = "user-exhausted-small";
    const allPosts = [
      { postId: "post-1", score: 100 },
      { postId: "post-2", score: 90 },
    ];

    mockRedis.zrange
      .mockResolvedValueOnce(["post-1", "post-2"])
      .mockResolvedValueOnce([]);
    mockRedis.zcard.mockResolvedValueOnce(2);

    mockRedis.zrevrangebyscore
      .mockResolvedValueOnce(toZsetReply(allPosts))
      .mockResolvedValueOnce(toZsetReply(allPosts));

    mockPipeline.exec
      .mockResolvedValueOnce([
        [null, buildRankHash("author-1")],
        [null, buildRankHash("author-2")],
      ])
      .mockResolvedValueOnce([]);

    const res = await service.getTrendingPosts({ limit: 2 }, userId);

    expect(mockRedis.del).toHaveBeenCalledWith(`trending:seen:${userId}`);
    expect(res.data.map((d) => d.id)).toEqual(["post-1", "post-2"]);
  });

  it("should not read or write seen history for guest users", async () => {
    jest.spyOn(Math, "random").mockReturnValue(0);

    mockRedis.zrevrangebyscore.mockResolvedValueOnce(
      toZsetReply([
        { postId: "post-1", score: 100 },
        { postId: "post-2", score: 90 },
      ]),
    );
    mockPipeline.exec.mockResolvedValueOnce([
      [null, buildRankHash("author-1")],
      [null, buildRankHash("author-2")],
    ]);

    const res = await service.getTrendingPosts({ limit: 2 }, undefined);

    expect(res.data.map((d) => d.id)).toEqual(["post-1", "post-2"]);
    expect(mockRedis.zrange).not.toHaveBeenCalled();
    expect(mockPipeline.zadd).not.toHaveBeenCalled();
  });

  it("should apply bounded exploration jitter (up to +8%) to break near-ties between sessions", async () => {
    // post-1 base=100 (norm 1.0), post-2 base=96 (norm 0.96)
    // Jitter: post-1 gets 0.0 -> 1.00; post-2 gets 0.08 -> 0.96 * 1.08 = 1.0368 > 1.00
    jest.spyOn(Math, "random").mockReturnValueOnce(0).mockReturnValueOnce(1);

    mockRedis.zrevrangebyscore.mockResolvedValueOnce(
      toZsetReply([
        { postId: "post-1", score: 100 },
        { postId: "post-2", score: 96 },
      ]),
    );
    mockPipeline.exec
      .mockResolvedValueOnce([
        [null, buildRankHash("author-1")],
        [null, buildRankHash("author-2")],
      ])
      .mockResolvedValueOnce([]);

    const res = await service.getTrendingPosts({ limit: 2 }, "user-jitter");

    expect(res.data.map((d) => d.id)).toEqual(["post-2", "post-1"]);
  });

  it("should still drop HARD_BLOCK and ALLOW_WITH_SUPPORT posts even when unseen", async () => {
    jest.spyOn(Math, "random").mockReturnValue(0);

    mockRedis.zrevrangebyscore.mockResolvedValueOnce(
      toZsetReply([
        { postId: "post-blocked", score: 100 },
        { postId: "post-support", score: 95 },
        { postId: "post-safe", score: 80 },
      ]),
    );
    mockPipeline.exec
      .mockResolvedValueOnce([
        [
          null,
          buildRankHash("a1", {
            moderationAction: ModerationAction.HARD_BLOCK,
          }),
        ],
        [
          null,
          buildRankHash("a2", {
            moderationAction: ModerationAction.ALLOW_WITH_SUPPORT,
            needsMentalSupport: "true",
          }),
        ],
        [null, buildRankHash("a3")],
      ])
      .mockResolvedValueOnce([]);

    const res = await service.getTrendingPosts({ limit: 5 }, "user-safe");

    expect(res.data.map((d) => d.id)).toEqual(["post-safe"]);
  });
});
