import 'reflect-metadata';
import { EmotionTimeWindow } from '@repo/dtos';
import { SnapshotProcessor } from './snapshot.processor';

describe('SnapshotProcessor', () => {
  const now = new Date('2026-12-30T12:00:00.000Z');
  let repo: any;
  let snapshotService: any;
  let eventEmitter: any;
  let processor: SnapshotProcessor;

  beforeEach(() => {
    repo = {
      getLatestSnapshot: jest.fn(),
      getAggregatesByUserSince: jest.fn(),
      insertSnapshot: jest.fn().mockResolvedValue(undefined),
      getEarliestEventTime: jest.fn(),
    };
    snapshotService = {
      computeSnapshot: jest.fn((userId, window) => ({ userId, window })),
    };
    eventEmitter = {
      emit: jest.fn(),
    };
    processor = new SnapshotProcessor(repo, snapshotService, eventEmitter);
  });

  it('recomputes all three windows when no previous snapshots exist', async () => {
    repo.getLatestSnapshot.mockResolvedValue(null);
    repo.getAggregatesByUserSince.mockResolvedValue([
      { createdAt: new Date(now.getTime() - 2 * 60 * 60 * 1000) },
      { createdAt: new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000) },
      { createdAt: new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000) },
    ]);

    const res = await processor.recomputeUserSnapshots('u1', now);
    expect(res).toEqual({ success: true, userId: 'u1', snapshotsUpdated: 3 });
    expect(repo.insertSnapshot).toHaveBeenCalledTimes(3);
    expect(eventEmitter.emit).toHaveBeenCalledWith('snapshot.updated', {
      userId: 'u1',
      timestamp: now.toISOString(),
    });
  });

  it('recomputes only 1d when 7d and 30d snapshots are still fresh', async () => {
    const fresh7d = new Date(now.getTime() - 2 * 60 * 60 * 1000);
    const fresh30d = new Date(now.getTime() - 12 * 60 * 60 * 1000);
    repo.getLatestSnapshot.mockImplementation(
      (_userId: string, window: EmotionTimeWindow) => {
        if (window === EmotionTimeWindow.SEVEN_DAYS)
          return Promise.resolve({ createdAt: fresh7d });
        if (window === EmotionTimeWindow.THIRTY_DAYS)
          return Promise.resolve({ createdAt: fresh30d });
        return Promise.resolve(null);
      },
    );
    repo.getAggregatesByUserSince.mockResolvedValue([]);

    const res = await processor.recomputeUserSnapshots('u1', now);
    expect(res).toEqual({ success: true, userId: 'u1', snapshotsUpdated: 1 });
    expect(snapshotService.computeSnapshot).toHaveBeenCalledTimes(1);
  });

  it('returns failure result when repository throws', async () => {
    repo.getLatestSnapshot.mockRejectedValue(new Error('DB down'));

    const res = await processor.recomputeUserSnapshots('u1', now);
    expect(res).toEqual({ success: false, userId: 'u1', snapshotsUpdated: 0 });
    expect(eventEmitter.emit).not.toHaveBeenCalled();
  });

  it('skips backfill when user has no earliest event', async () => {
    repo.getEarliestEventTime.mockResolvedValue(null);
    await processor.backfillUserSnapshots('u1');
    expect(repo.getLatestSnapshot).not.toHaveBeenCalled();
  });

  it('backfills hourly steps across range', async () => {
    const start = new Date('2026-12-30T08:00:00.000Z');
    const end = new Date('2026-12-30T10:00:00.000Z');
    repo.getEarliestEventTime.mockResolvedValue(
      new Date('2026-12-28T00:00:00.000Z'),
    );
    const spy = jest
      .spyOn(processor, 'recomputeUserSnapshots')
      .mockResolvedValue({ success: true, userId: 'u1', snapshotsUpdated: 1 });

    await processor.backfillUserSnapshots('u1', {
      startTime: start,
      endTime: end,
      stepMinutes: 60,
    });
    expect(spy).toHaveBeenCalledTimes(3);
  });
});
