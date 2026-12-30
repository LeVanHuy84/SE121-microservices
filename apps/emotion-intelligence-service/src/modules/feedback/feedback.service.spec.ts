import 'reflect-metadata';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Emotion, TargetType } from '@repo/dtos';
import { FeedbackService } from './feedback.service';

describe('FeedbackService', () => {
  let feedbackRepo: any;
  let analyticsRepo: any;
  let service: FeedbackService;

  beforeEach(() => {
    feedbackRepo = {
      createFeedback: jest.fn(),
      findByTarget: jest.fn(),
    };
    analyticsRepo = {
      findLatestByTarget: jest.fn(),
    };
    service = new FeedbackService(feedbackRepo, analyticsRepo);
  });

  it('validates input and throws when analysis snapshot is missing', async () => {
    await expect(
      service.createFeedback('u1', {
        targetId: '',
        targetType: TargetType.POST,
      } as any),
    ).rejects.toThrow(BadRequestException);

    analyticsRepo.findLatestByTarget.mockResolvedValueOnce(null);
    await expect(
      service.createFeedback('u1', {
        targetId: 'p1',
        targetType: TargetType.POST,
        isAccurate: true,
      } as any),
    ).rejects.toThrow(NotFoundException);
  });

  it('creates feedback and maps response DTO', async () => {
    analyticsRepo.findLatestByTarget.mockResolvedValueOnce({
      finalEmotion: 'sadness',
      finalConfidence: 0.85,
      modelVersion: 'v2',
    });
    feedbackRepo.createFeedback.mockResolvedValueOnce({
      _id: 'fb-1',
      targetId: 'p1',
      targetType: TargetType.POST,
      isAccurate: false,
      expectedEmotion: Emotion.JOY,
      predictedEmotion: 'SADNESS',
      confidence: 0.85,
      modelVersion: 'v2',
      createdAt: new Date(),
    });

    const dto = await service.createFeedback('u1', {
      targetId: 'p1',
      targetType: TargetType.POST,
      isAccurate: false,
      expectedEmotion: Emotion.JOY,
    } as any);
    expect(dto.id).toBe('fb-1');
    expect(dto.predictedEmotion).toBe('SADNESS');
  });

  it('returns feedback list by target', async () => {
    feedbackRepo.findByTarget.mockResolvedValueOnce([
      {
        _id: 'fb-1',
        targetId: 'p1',
        targetType: TargetType.POST,
        isAccurate: true,
      },
    ]);
    const list = await service.getFeedbackByTarget('u1', 'p1', TargetType.POST);
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe('fb-1');
  });
});
