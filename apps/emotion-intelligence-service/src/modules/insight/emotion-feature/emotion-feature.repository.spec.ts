import 'reflect-metadata';
import { EmotionTimeWindow, RiskLevel } from '@repo/dtos';
import { EmotionFeatureRepository } from './emotion-feature.repository';

describe('EmotionFeatureRepository', () => {
  const makeQuery = (val: any) => ({
    sort: jest.fn().mockReturnThis(),
    lean: jest.fn().mockReturnThis(),
    exec: jest.fn().mockResolvedValue(val),
  });

  let profileModel: any;
  let snapshotModel: any;
  let aggregateModel: any;
  let riskModel: any;
  let repo: EmotionFeatureRepository;

  beforeEach(() => {
    profileModel = { findOne: jest.fn(() => makeQuery(null)) };
    snapshotModel = { findOne: jest.fn(() => makeQuery(null)) };
    aggregateModel = { find: jest.fn(() => makeQuery([])) };
    riskModel = { findOne: jest.fn(() => makeQuery(null)) };
    repo = new EmotionFeatureRepository(
      profileModel,
      snapshotModel,
      aggregateModel,
      riskModel,
    );
  });

  it('queries profile, latest snapshots, range aggregates, and risk state', async () => {
    profileModel.findOne.mockReturnValueOnce(
      makeQuery({ emotionMomentum: 0.2 }),
    );
    expect((await repo.findProfileByUserId('u1'))?.emotionMomentum).toBe(0.2);

    snapshotModel.findOne
      .mockReturnValueOnce(makeQuery({ riskScore: 0.3 }))
      .mockReturnValueOnce(makeQuery({ riskScore: 0.5 }));
    const snaps = await repo.getLatestSnapshots('u1');
    expect(snaps.snapshot1d?.riskScore).toBe(0.3);
    expect(snaps.snapshot7d?.riskScore).toBe(0.5);

    aggregateModel.find.mockReturnValueOnce(
      makeQuery([{ finalScores: { joy: 1 } }]),
    );
    expect(
      await repo.findAggregatesByUserIdInRange('u1', new Date(), new Date()),
    ).toHaveLength(1);

    riskModel.findOne.mockReturnValueOnce(
      makeQuery({ riskLevel: RiskLevel.NORMAL, riskScore: 0.1 }),
    );
    expect((await repo.findRiskState('u1'))?.riskLevel).toBe(RiskLevel.NORMAL);

    snapshotModel.findOne.mockReturnValueOnce(
      makeQuery({ negativeRatio: 0.2 }),
    );
    expect(
      (await repo.getLatestSnapshot('u1', EmotionTimeWindow.ONE_DAY))
        ?.negativeRatio,
    ).toBe(0.2);
  });
});
