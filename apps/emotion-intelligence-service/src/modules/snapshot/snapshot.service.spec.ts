import 'reflect-metadata';
import { EmotionTimeWindow } from '@repo/dtos';
import { SnapshotService } from './snapshot.service';

describe('SnapshotService', () => {
  let service: SnapshotService;
  const now = new Date('2026-12-30T00:00:00.000Z');

  beforeEach(() => {
    service = new SnapshotService();
  });

  it('returns zeroed snapshot when there are no events and no previous snapshot', () => {
    const result = service.computeSnapshot(
      'u1',
      EmotionTimeWindow.ONE_DAY,
      [],
      null,
      now,
    );
    expect(result.userId).toBe('u1');
    expect(result.window).toBe(EmotionTimeWindow.ONE_DAY);
    expect(result.negativeRatio).toBe(0);
    expect(result.emotionVolatility).toBe(0);
    expect(result.trend).toBe(0);
    expect(result.baselineNegativeRatio).toBe(0);
    expect(result.riskScore).toBe(0);
    expect(result.createdAt).toBe(now);
  });

  it('decays previous snapshot when there are no new events', () => {
    const prev: any = {
      emotionDistribution: { sadness: 0.6, joy: 0.4 },
      negativeRatio: 0.5,
      emotionVolatility: 0.2,
      trend: 0.1,
      baselineNegativeRatio: 0.4,
      riskScore: 0.3,
    };

    const result = service.computeSnapshot(
      'u1',
      EmotionTimeWindow.SEVEN_DAYS,
      [],
      prev,
      now,
    );
    expect(result.negativeRatio).toBeCloseTo(0.49, 4);
    expect(result.baselineNegativeRatio).toBeCloseTo(0.398, 4);
    expect(result.riskScore).toBeCloseTo(0.291, 4);
    expect(result.emotionVolatility).toBeCloseTo(0.2, 4);
    expect(result.trend).toBeCloseTo(0.1, 4);
    expect(result.emotionDistribution.sadness).toBeCloseTo(0.6, 4);
    expect(result.emotionDistribution.joy).toBeCloseTo(0.4, 4);
  });

  it('computes distribution, trend, baseline, volatility, and riskScore from score maps', () => {
    const aggregates: any[] = [
      { finalScores: { sadness: 0.6, anger: 0.2, joy: 0.2 }, createdAt: now },
      { finalScores: { joy: 0.8, neutral: 0.2 }, createdAt: now },
    ];
    const prev: any = {
      emotionDistribution: {},
      negativeRatio: 0.2,
      emotionVolatility: 0.1,
      trend: 0,
      baselineNegativeRatio: 0.2,
      riskScore: 0.1,
    };

    const result = service.computeSnapshot(
      'u1',
      EmotionTimeWindow.ONE_DAY,
      aggregates,
      prev,
      now,
    );
    expect(result.negativeRatio).toBeCloseTo(0.4, 4);
    expect(result.trend).toBeCloseTo(0.2, 4);
    expect(result.baselineNegativeRatio).toBeCloseTo(0.25, 4); // 0.25*0.4 + 0.75*0.2
    expect(result.emotionVolatility).toBeGreaterThan(0);
    expect(result.riskScore).toBeGreaterThan(0);
  });

  it('falls back to one-hot finalEmotion when finalScores are missing or invalid', () => {
    const aggregates: any[] = [
      {
        finalEmotion: 'fear',
        finalScores: { fear: -1, '': 5 },
        createdAt: now,
      },
      { finalEmotion: 'sadness', createdAt: now },
    ];

    const result = service.computeSnapshot(
      'u1',
      EmotionTimeWindow.THIRTY_DAYS,
      aggregates,
      undefined,
      now,
    );
    expect(result.emotionDistribution.fear).toBeCloseTo(0.5, 4);
    expect(result.emotionDistribution.sadness).toBeCloseTo(0.5, 4);
    expect(result.negativeRatio).toBeCloseTo(1, 4);
  });
});
