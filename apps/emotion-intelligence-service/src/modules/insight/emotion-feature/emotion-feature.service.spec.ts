import 'reflect-metadata';
import { EmotionTimeWindow, RiskLevel } from '@repo/dtos';
import { EmotionFeatureService } from './emotion-feature.service';

describe('EmotionFeatureService', () => {
  let repo: any;
  let service: EmotionFeatureService;

  beforeEach(() => {
    repo = {
      findProfileByUserId: jest.fn(),
      getLatestSnapshots: jest.fn(),
      getLatestSnapshot: jest.fn(),
      findRiskState: jest.fn(),
    };
    service = new EmotionFeatureService(repo);
  });

  it('returns neutral fallbacks when profile and snapshots are missing', async () => {
    repo.findProfileByUserId.mockResolvedValueOnce(null);
    repo.getLatestSnapshots.mockResolvedValueOnce({
      snapshot1d: null,
      snapshot7d: null,
    });

    const features = await service.getUserEmotionFeatures('u1');
    expect(features.userEmotionPreference.neutral).toBe(0.4);
    expect(features.last24hEmotionDistribution.neutral).toBe(0.4);
    expect(features.negativeRatio7d).toBe(0);
    expect(features.recentNegativityScore).toBe(0);
  });

  it('maps user emotion features from profile and snapshots', async () => {
    repo.findProfileByUserId.mockResolvedValueOnce({
      emotionVectorEMA: { sadness: 0.7, joy: 0.3 },
      recentNegativityScore: 0.6,
      emotionMomentum: 0.15,
    });
    repo.getLatestSnapshots.mockResolvedValueOnce({
      snapshot1d: { emotionDistribution: { sadness: 0.8, joy: 0.2 } },
      snapshot7d: {
        negativeRatio: 0.55,
        emotionVolatility: 0.25,
        riskScore: 0.65,
      },
    });

    const features = await service.getUserEmotionFeatures('u1');
    expect(features.userEmotionPreference.sadness).toBe(0.7);
    expect(features.last24hEmotionDistribution.sadness).toBe(0.8);
    expect(features.negativeRatio7d).toBe(0.55);
    expect(features.riskScore).toBe(0.65);
  });

  it('derives risk level tiers when riskState is absent', async () => {
    const cases: Array<[number, RiskLevel]> = [
      [0.9, RiskLevel.CRISIS],
      [0.75, RiskLevel.HIGH_RISK],
      [0.55, RiskLevel.MODERATE_RISK],
      [0.35, RiskLevel.MILD_STRESS],
      [0.1, RiskLevel.NORMAL],
    ];
    for (const [score, expected] of cases) {
      repo.findProfileByUserId.mockResolvedValueOnce(null);
      repo.getLatestSnapshot.mockResolvedValueOnce({
        riskScore: score,
        emotionVolatility: 0.1,
        trend: 0.05,
      });
      repo.findRiskState.mockResolvedValueOnce(null);
      const signal = await service.getUserEmotionSignal('u1');
      expect(signal.riskLevel).toBe(expected);
      expect(signal.window).toBe(EmotionTimeWindow.ONE_DAY);
    }
  });
});
