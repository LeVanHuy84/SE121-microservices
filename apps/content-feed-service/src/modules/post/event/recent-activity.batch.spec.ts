import 'reflect-metadata';
import { TargetType } from '@repo/dtos';
import { RecentActivityBatch } from './recent-activity.batch';

describe('RecentActivityBatch', () => {
  it('returns early when snapshot buffer is empty', async () => {
    const buffer = {
      snapshotAndGetAll: jest.fn().mockResolvedValue({}),
      clearProcessingSnapshot: jest.fn(),
    };
    const batch = new RecentActivityBatch(
      buffer as any,
      {} as any,
      { manager: { findOne: jest.fn() } } as any,
      { sendNotification: jest.fn() } as any,
    );

    await batch.flushRecentActivities();
    expect(buffer.clearProcessingSnapshot).not.toHaveBeenCalled();
  });

  it('flushes POST and SHARE activities, skips self-actions, and clears snapshot', async () => {
    const buffer = {
      snapshotAndGetAll: jest.fn().mockResolvedValue({
        k1: {
          idempotentKey: 'i1',
          actorId: 'u1',
          targetId: 'p1',
          targetType: TargetType.POST,
          type: 'reaction',
        },
        k2: {
          idempotentKey: 'i2',
          actorId: 'u1',
          targetId: 's1',
          targetType: TargetType.SHARE,
          type: 'comment',
        },
      }),
      clearProcessingSnapshot: jest.fn().mockResolvedValue(undefined),
    };
    const userClient = {
      getUserInfo: jest.fn().mockResolvedValue({
        firstName: 'An',
        lastName: 'Le',
        avatarUrl: 'https://img/a.png',
      }),
    };
    const dataSource = {
      manager: {
        findOne: jest
          .fn()
          .mockResolvedValueOnce({ userId: 'u2', content: 'Post body' })
          .mockResolvedValueOnce({ userId: 'u1', content: 'Self share' }),
      },
    };
    const notificationService = {
      sendNotification: jest.fn().mockResolvedValue(undefined),
    };
    const batch = new RecentActivityBatch(
      buffer as any,
      userClient as any,
      dataSource as any,
      notificationService as any,
    );

    await batch.flushRecentActivities();
    expect(notificationService.sendNotification).toHaveBeenCalledTimes(1);
    expect(buffer.clearProcessingSnapshot).toHaveBeenCalled();
  });
});
