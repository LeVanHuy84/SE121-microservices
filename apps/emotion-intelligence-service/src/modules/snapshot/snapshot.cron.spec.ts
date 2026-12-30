import 'reflect-metadata';
import { SNAPSHOT_DIRTY_USERS_KEY } from 'src/common/constants';
import { SnapshotCron } from './snapshot.cron';

describe('SnapshotCron', () => {
  let redis: any;
  let snapshotProcessor: any;
  let cron: SnapshotCron;

  beforeEach(() => {
    redis = {
      smembers: jest.fn(),
      srem: jest.fn().mockResolvedValue(1),
    };
    snapshotProcessor = {
      recomputeUserSnapshots: jest.fn(),
    };
    cron = new SnapshotCron(redis, snapshotProcessor);
  });

  it('returns early when no dirty users exist', async () => {
    redis.smembers.mockResolvedValueOnce([]);
    await cron.runDirtyAggregation();
    expect(snapshotProcessor.recomputeUserSnapshots).not.toHaveBeenCalled();
  });

  it('removes succeeded users from dirty set and handles failures', async () => {
    redis.smembers.mockResolvedValueOnce(['u1', 'u2', 'u3']);
    snapshotProcessor.recomputeUserSnapshots
      .mockResolvedValueOnce({ success: true })
      .mockResolvedValueOnce({ success: false })
      .mockRejectedValueOnce(new Error('crash'));

    await cron.runDirtyAggregation();
    expect(redis.srem).toHaveBeenCalledTimes(1);
    expect(redis.srem).toHaveBeenCalledWith(SNAPSHOT_DIRTY_USERS_KEY, 'u1');
  });
});
