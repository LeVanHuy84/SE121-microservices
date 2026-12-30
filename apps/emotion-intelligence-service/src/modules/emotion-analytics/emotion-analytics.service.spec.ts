import 'reflect-metadata';
import { NotFoundException, RequestTimeoutException } from '@nestjs/common';
import { TargetType } from '@repo/dtos';
import { of, throwError } from 'rxjs';
import { EmotionAnalyticsService } from './emotion-analytics.service';

describe('EmotionAnalyticsService', () => {
  let analyticsRepo: any;
  let postClient: any;
  let service: EmotionAnalyticsService;

  beforeEach(() => {
    analyticsRepo = { findLatestByTarget: jest.fn() };
    postClient = { send: jest.fn() };
    service = new EmotionAnalyticsService(analyticsRepo, postClient);
  });

  it('throws NotFoundException when snapshot is missing or targetType invalid', async () => {
    analyticsRepo.findLatestByTarget.mockResolvedValueOnce(null);
    await expect(
      service.getByTarget({
        userId: 'u1',
        targetId: 'p1',
        targetType: TargetType.POST,
      }),
    ).rejects.toThrow(NotFoundException);

    analyticsRepo.findLatestByTarget.mockResolvedValueOnce({ targetId: 's1' });
    await expect(
      service.getByTarget({
        userId: 'u1',
        targetId: 's1',
        targetType: TargetType.SHARE,
      }),
    ).rejects.toThrow(NotFoundException);
  });

  it('maps snapshot and fetched post content to AnalysisSummaryDto', async () => {
    analyticsRepo.findLatestByTarget.mockResolvedValueOnce({
      targetId: 'p1',
      targetType: TargetType.POST,
      finalEmotion: 'joy',
      finalConfidence: 0.9,
      finalScores: { joy: 0.9 },
      createdAt: new Date(),
    });
    postClient.send.mockReturnValueOnce(of({ id: 'p1', content: 'hello' }));

    const res = await service.getByTarget({
      userId: 'u1',
      targetId: 'p1',
      targetType: TargetType.POST,
    });
    expect(res.finalEmotion).toBe('joy');
    expect(res.content).toEqual({ id: 'p1', content: 'hello' });
  });

  it('maps TimeoutError to RequestTimeoutException', async () => {
    analyticsRepo.findLatestByTarget.mockResolvedValueOnce({ targetId: 'p1' });
    const timeoutErr = new Error('timeout');
    timeoutErr.name = 'TimeoutError';
    postClient.send.mockReturnValueOnce(throwError(() => timeoutErr));

    await expect(
      service.getByTarget({
        userId: 'u1',
        targetId: 'p1',
        targetType: TargetType.COMMENT,
      }),
    ).rejects.toThrow(RequestTimeoutException);
  });
});
