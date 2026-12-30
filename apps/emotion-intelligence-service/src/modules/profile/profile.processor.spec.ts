import 'reflect-metadata';
import { ProfileProcessor } from './profile.processor';

describe('ProfileProcessor', () => {
  let repo: any;
  let profileService: any;
  let timeDecay: any;
  let processor: ProfileProcessor;

  beforeEach(() => {
    repo = {
      findInactiveProfiles: jest.fn(),
      upsert: jest.fn().mockResolvedValue(undefined),
      getByUserId: jest.fn(),
      getAggregatesByUserAfter: jest.fn(),
    };
    profileService = {
      applyEventLevelUpdate: jest.fn().mockReturnValue({
        emotionVectorEMA: { sadness: 0.4 },
        recentNegativityScore: 0.35,
        negativeEventStreak: 2,
        lastEventAt: new Date('2026-12-30T00:00:00.000Z'),
        lastStrongNegativeAt: null,
        emotionMomentum: 0.1,
      }),
    };
    timeDecay = {
      calculateDecayedScore: jest.fn().mockReturnValue(0.2),
    };
    processor = new ProfileProcessor(repo, profileService, timeDecay);
  });

  it('decays inactive profiles and continues when one fails', async () => {
    repo.findInactiveProfiles.mockResolvedValueOnce([
      {
        userId: 'u1',
        recentNegativityScore: 0.6,
        consecutiveNegativeDays: 2,
        lastEventAt: new Date(Date.now() - 48 * 3600_000),
      },
      { userId: 'u2', recentNegativityScore: 0.4, consecutiveNegativeDays: 0 },
    ]);
    repo.upsert
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('db fail'));

    const res = await processor.processDailyDecaySweep();
    expect(res.processedCount).toBe(1);
    expect(timeDecay.calculateDecayedScore).toHaveBeenCalled();
  });

  it('skips upsert when no new window events exist', async () => {
    repo.getByUserId.mockResolvedValueOnce({
      userId: 'u1',
      lastEventAt: new Date(),
    });
    repo.getAggregatesByUserAfter.mockResolvedValueOnce([]);

    const res = await processor.upsertUserProfile('u1');
    expect(res).toEqual({ success: true, userId: 'u1' });
    expect(repo.upsert).not.toHaveBeenCalled();
  });

  it('applies event-level update and upserts profile', async () => {
    repo.getByUserId.mockResolvedValueOnce({
      userId: 'u1',
      recentNegativityScore: 0.2,
      consecutiveNegativeDays: 1,
    });
    repo.getAggregatesByUserAfter.mockResolvedValueOnce([
      { finalEmotion: 'sadness' },
    ]);

    const res = await processor.upsertUserProfile('u1');
    expect(res).toEqual({ success: true, userId: 'u1' });
    expect(profileService.applyEventLevelUpdate).toHaveBeenCalled();
    expect(repo.upsert).toHaveBeenCalledWith(
      'u1',
      expect.objectContaining({
        userId: 'u1',
        recentNegativityScore: 0.35,
        consecutiveNegativeDays: 2,
      }),
    );
  });

  it('returns success=false when repository throws', async () => {
    repo.getByUserId.mockRejectedValueOnce(new Error('boom'));
    expect(await processor.upsertUserProfile('u1')).toEqual({
      success: false,
      userId: 'u1',
    });
  });
});
