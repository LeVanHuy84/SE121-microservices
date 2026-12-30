import 'reflect-metadata';
import { ProfileRepository } from './profile.repository';

describe('ProfileRepository', () => {
  const makeQuery = (val: any) => ({
    sort: jest.fn().mockReturnThis(),
    lean: jest.fn().mockReturnThis(),
    exec: jest.fn().mockResolvedValue(val),
  });

  let profileModel: any;
  let aggregateModel: any;
  let riskStateModel: any;
  let repo: ProfileRepository;

  beforeEach(() => {
    profileModel = {
      findOne: jest.fn(() => makeQuery(null)),
      updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
      find: jest.fn(() => makeQuery([])),
    };
    aggregateModel = { find: jest.fn(() => makeQuery([])) };
    riskStateModel = { findOne: jest.fn(() => makeQuery(null)) };
    repo = new ProfileRepository(profileModel, aggregateModel, riskStateModel);
  });

  it('returns existing profile or default profile when missing', async () => {
    const def = await repo.getByUserId('u1');
    expect(def.userId).toBe('u1');
    expect(def.emotionVectorEMA.neutral).toBe(0.3);

    profileModel.findOne.mockReturnValueOnce(
      makeQuery({ userId: 'u2', emotionMomentum: 0.4 }),
    );
    expect((await repo.getByUserId('u2')).emotionMomentum).toBe(0.4);
  });

  it('fetches risk state, upserts profile, finds inactive, and queries aggregates', async () => {
    riskStateModel.findOne.mockReturnValueOnce(
      makeQuery({ riskLevel: 'NORMAL' }),
    );
    expect(await repo.getRiskStateByUserId('u1')).toEqual({
      riskLevel: 'NORMAL',
    });

    await repo.upsert('u1', {
      recentNegativityScore: 0.5,
      consecutiveNegativeDays: 2,
    });
    expect(profileModel.updateOne).toHaveBeenCalled();

    profileModel.find.mockReturnValueOnce(makeQuery([{ userId: 'u1' }]));
    expect(await repo.findInactiveProfiles(new Date())).toHaveLength(1);

    aggregateModel.find.mockReturnValueOnce(
      makeQuery([{ finalEmotion: 'joy' }]),
    );
    expect(
      await repo.getAggregatesByUserAfter('u1', new Date(), new Date()),
    ).toHaveLength(1);
    expect(
      await repo.getAggregatesByUserAfter('u1', undefined, new Date()),
    ).toHaveLength(0);
  });
});
