import 'reflect-metadata';
import { EmotionTimeWindow } from '@repo/dtos';
import { SnapshotRepository } from './snapshot.repository';

describe('SnapshotRepository', () => {
  const makeQuery = (val: any) => ({
    sort: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    lean: jest.fn().mockReturnThis(),
    exec: jest.fn().mockResolvedValue(val),
  });

  let aggregateModel: any;
  let snapshotModel: any;
  let repo: SnapshotRepository;

  beforeEach(() => {
    aggregateModel = {
      find: jest.fn(() => makeQuery([])),
      findOne: jest.fn(() => makeQuery(null)),
    };
    snapshotModel = {
      updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
      create: jest.fn().mockResolvedValue({}),
      findOne: jest.fn(() => makeQuery(null)),
      find: jest.fn(() => makeQuery([])),
    };
    repo = new SnapshotRepository(aggregateModel, snapshotModel);
  });

  it('queries aggregates, upserts, inserts, and reads latest/previous snapshots', async () => {
    aggregateModel.find.mockReturnValueOnce(
      makeQuery([{ finalEmotion: 'sadness' }]),
    );
    expect(
      await repo.getAggregatesByUserSince('u1', new Date(), new Date()),
    ).toHaveLength(1);

    await repo.upsertUserWindowSnapshot('u1', EmotionTimeWindow.ONE_DAY, {
      userId: 'u1',
    } as any);
    expect(snapshotModel.updateOne).toHaveBeenCalled();

    await repo.insertSnapshot({ userId: 'u1' } as any);
    expect(snapshotModel.create).toHaveBeenCalled();

    snapshotModel.findOne.mockReturnValueOnce(makeQuery({ riskScore: 0.4 }));
    expect(
      (await repo.getUserWindowSnapshot('u1', EmotionTimeWindow.ONE_DAY))
        ?.riskScore,
    ).toBe(0.4);

    snapshotModel.find.mockReturnValueOnce(makeQuery([{ riskScore: 0.2 }]));
    expect(
      (await repo.getPreviousSnapshot('u1', EmotionTimeWindow.ONE_DAY))
        ?.riskScore,
    ).toBe(0.2);

    const createdAt = new Date('2026-12-01T00:00:00.000Z');
    aggregateModel.findOne.mockReturnValueOnce(makeQuery({ createdAt }));
    expect(await repo.getEarliestEventTime('u1')).toBe(createdAt);
  });
});
