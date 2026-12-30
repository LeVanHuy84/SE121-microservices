import 'reflect-metadata';
import {
  EmotionTimeWindow,
  InsightTone,
  InsightType,
  RiskLevel,
} from '@repo/dtos';
import { DashboardService } from './dashboard.service';

describe('DashboardService', () => {
  let dashboardRepo: any;
  let insightFacade: any;
  let redis: any;
  let service: DashboardService;

  beforeEach(() => {
    dashboardRepo = {
      findRiskStateByUserId: jest.fn(),
      findProfileByUserId: jest.fn(),
      findSummarySnapshots: jest.fn(),
      findLatestSnapshots: jest.fn(),
      findLatestSnapshotByWindow: jest.fn(),
      getInsightsData: jest.fn(),
      findHistoryByUserCursor: jest.fn(),
    };
    insightFacade = {
      generate: jest.fn().mockReturnValue([]),
    };
    redis = {
      get: jest.fn().mockResolvedValue(null),
      set: jest.fn().mockResolvedValue('OK'),
    };
    service = new DashboardService(dashboardRepo, insightFacade, redis);
  });

  it('returns cached summary on cache hit', async () => {
    redis.get.mockResolvedValueOnce(
      JSON.stringify({ riskLevel: RiskLevel.NORMAL, riskScore: 0.1 }),
    );
    const res = await service.getSummary('u1');
    expect(res.riskLevel).toBe(RiskLevel.NORMAL);
    expect(dashboardRepo.findRiskStateByUserId).not.toHaveBeenCalled();
  });

  it('returns default summary when riskState or profile is missing', async () => {
    dashboardRepo.findRiskStateByUserId.mockResolvedValueOnce(null);
    dashboardRepo.findProfileByUserId.mockResolvedValueOnce(null);
    dashboardRepo.findSummarySnapshots.mockResolvedValueOnce({});
    dashboardRepo.findLatestSnapshots.mockResolvedValueOnce([]);

    const res = await service.getSummary('u1');
    expect(res.riskLevel).toBe(RiskLevel.NORMAL);
    expect(res.riskScore).toBe(0);
    expect(redis.set).toHaveBeenCalled();
  });

  it('computes full dashboard summary with trend, baseline, and dominant emotion', async () => {
    dashboardRepo.findRiskStateByUserId.mockResolvedValueOnce({
      riskLevel: RiskLevel.MODERATE_RISK,
      riskScore: 0.55,
      lastEvaluatedAt: new Date('2026-12-30T00:00:00.000Z'),
    });
    dashboardRepo.findProfileByUserId.mockResolvedValueOnce({
      emotionVectorEMA: { sadness: 0.6, joy: 0.4 },
      consecutiveNegativeDays: 3,
      emotionMomentum: 0.15,
    });
    dashboardRepo.findSummarySnapshots.mockResolvedValueOnce({
      snapshot1d: { negativeRatio: 0.5 },
      snapshot30d: { baselineNegativeRatio: 0.3 },
    });
    dashboardRepo.findLatestSnapshots.mockResolvedValueOnce([
      { negativeRatio: 0.5 },
      { negativeRatio: 0.35 },
    ]);

    const res = await service.getSummary('u1');
    expect(res.riskLevel).toBe(RiskLevel.MODERATE_RISK);
    expect(res.recentNegativityScore).toBe(50);
    expect(res.dominantEmotion).toBe('sadness');
    expect(res.shortTermTrend).toBeCloseTo(0.15, 4);
    expect(res.vsBaseline).toBeCloseTo(0.2, 4);
  });

  it('computes trend data and empty trend fallback', async () => {
    dashboardRepo.findLatestSnapshots.mockResolvedValueOnce([]);
    const empty = await service.getTrend({
      userId: 'u1',
      window: EmotionTimeWindow.ONE_DAY,
    });
    expect(empty).toEqual({
      data: [],
      current: 0,
      previous: null,
      trend: 0,
      baseline: 0,
    });

    const d1 = new Date('2026-12-29T00:00:00.000Z');
    const d2 = new Date('2026-12-30T00:00:00.000Z');
    dashboardRepo.findLatestSnapshots.mockResolvedValueOnce([
      { createdAt: d2, negativeRatio: 0.6, baselineNegativeRatio: 0.4 },
      { createdAt: d1, negativeRatio: 0.4, baselineNegativeRatio: 0.4 },
    ]);
    const trend = await service.getTrend({
      userId: 'u1',
      window: EmotionTimeWindow.SEVEN_DAYS,
    });
    expect(trend.data).toHaveLength(2);
    expect(trend.current).toBe(0.6);
    expect(trend.previous).toBe(0.4);
    expect(trend.trend).toBeCloseTo(0.2, 4);
  });

  it('computes normalized emotion distribution and fallback', async () => {
    dashboardRepo.findLatestSnapshotByWindow.mockResolvedValueOnce(null);
    expect(
      await service.getDistribution({
        userId: 'u1',
        window: EmotionTimeWindow.THIRTY_DAYS,
      }),
    ).toEqual({ distribution: {}, dominantEmotion: 'Chưa có dữ liệu' });

    dashboardRepo.findLatestSnapshotByWindow.mockResolvedValueOnce({
      emotionDistribution: { sadness: 3, joy: 1 },
    });
    const dist = await service.getDistribution({
      userId: 'u1',
      window: EmotionTimeWindow.ONE_DAY,
    });
    expect(dist.dominantEmotion).toBe('sadness');
    expect(dist.distribution.sadness).toBeCloseTo(0.75, 4);
  });

  it('returns fallback insights and generated insights dropping priority', async () => {
    dashboardRepo.getInsightsData.mockResolvedValueOnce({});
    const fallback = await service.getInsights('u1');
    expect(fallback[0].type).toBe(InsightType.STABLE_STATE);

    dashboardRepo.getInsightsData.mockResolvedValueOnce({
      profile: {},
      riskState: {},
      snapshot1d: {},
    });
    insightFacade.generate.mockReturnValueOnce([
      {
        type: InsightType.STABLE_STATE,
        message: 'ok',
        tone: InsightTone.NEUTRAL,
        priority: 1,
      },
    ]);
    const insights = await service.getInsights('u1');
    expect(insights[0]).toEqual({
      type: InsightType.STABLE_STATE,
      message: 'ok',
      tone: InsightTone.NEUTRAL,
    });
  });

  it('returns cursor-paginated history and tolerates redis errors', async () => {
    redis.get.mockRejectedValueOnce(new Error('redis down'));
    dashboardRepo.findHistoryByUserCursor.mockResolvedValueOnce([]);
    const empty = await service.getHistory('u1', { limit: 1 });
    expect(empty.data).toEqual([]);

    const now = new Date();
    dashboardRepo.findHistoryByUserCursor.mockResolvedValueOnce([
      {
        _id: 'id-1',
        targetId: 'p1',
        targetType: 'POST',
        finalEmotion: 'joy',
        finalConfidence: 0.9,
        createdAt: now,
      },
      {
        _id: 'id-2',
        targetId: 'p2',
        targetType: 'POST',
        finalEmotion: 'sadness',
        finalConfidence: 0.8,
        createdAt: now,
      },
    ]);
    const page = await service.getHistory('u1', { limit: 1 });
    expect(page.hasNextPage).toBe(true);
    expect(page.nextCursor).toBe('id-1');
  });
});
