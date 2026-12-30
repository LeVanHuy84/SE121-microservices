import 'reflect-metadata';
import { Test, TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ModerationAction, ModerationLabel, TargetType } from '@repo/dtos';
import { IngestionService } from './ingestion.service';
import { getModelToken } from '@nestjs/mongoose';
import { EmotionAnalyticsSnapshot } from '../../mongo/schema/analytic-snapshot.schema';
import { ProactiveInterventionService } from '../proactive-intervention/proactive-intervention.service';

describe('IngestionService', () => {
  let service: IngestionService;
  let mockModel: any;
  let mockRedis: any;
  let mockProactive: any;

  beforeEach(async () => {
    mockModel = {
      deleteOne: jest.fn().mockResolvedValue({ deletedCount: 1 } as never),
      updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 } as never),
    };
    mockRedis = {
      sadd: jest.fn().mockResolvedValue(1 as never),
    };
    mockProactive = {
      evaluateFromEvent: jest.fn().mockResolvedValue(undefined as never),
      evaluateFromChatbotCrisis: jest
        .fn()
        .mockResolvedValue(undefined as never),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        IngestionService,
        {
          provide: getModelToken(EmotionAnalyticsSnapshot.name),
          useValue: mockModel,
        },
        {
          provide: 'default_IORedisModuleConnectionToken',
          useValue: mockRedis,
        },
        {
          provide: ProactiveInterventionService,
          useValue: mockProactive,
        },
      ],
    }).compile();

    service = module.get<IngestionService>(IngestionService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('upserts valid snapshot, marks user dirty, and evaluates proactive intervention', async () => {
    await service.handleCreated({
      userId: 'u1',
      targetId: 'p1',
      targetType: TargetType.POST,
      primaryEmotion: 'SADNESS',
      secondaryEmotions: ['FEAR'],
      scores: { sadness: 0.8 },
      confidence: 0.9,
      modelVersion: 'v2',
    } as any);

    expect(mockModel.updateOne).toHaveBeenCalled();
    expect(mockRedis.sadd).toHaveBeenCalledTimes(2);
    expect(mockProactive.evaluateFromEvent).toHaveBeenCalled();
  });

  it('deletes snapshot and stops for pure hard-block violation', async () => {
    await service.handleUpdated({
      userId: 'u1',
      targetId: 'p2',
      targetType: TargetType.POST,
      moderation: {
        action: ModerationAction.HARD_BLOCK,
        label: ModerationLabel.HATE_SPEECH,
      },
    } as any);

    expect(mockModel.deleteOne).toHaveBeenCalled();
    expect(mockProactive.evaluateFromEvent).not.toHaveBeenCalled();
  });

  it('deletes snapshot but still evaluates intervention for self-harm crisis', async () => {
    await service.handleAnalysisResult({
      userId: 'u1',
      targetId: 'p3',
      targetType: TargetType.POST,
      moderation: {
        action: ModerationAction.HARD_BLOCK,
        label: ModerationLabel.SELF_HARM,
        mentalHealthSupport: true,
      },
    } as any);

    expect(mockModel.deleteOne).toHaveBeenCalled();
    expect(mockProactive.evaluateFromEvent).toHaveBeenCalled();
  });

  it('forwards chatbot crisis alerts and swallows errors safely', async () => {
    await service.handleChatbotCrisisAlert({ userId: 'u1' });
    expect(mockProactive.evaluateFromChatbotCrisis).toHaveBeenCalled();

    mockProactive.evaluateFromChatbotCrisis.mockRejectedValueOnce(
      new Error('fail') as never,
    );
    await expect(
      service.handleChatbotCrisisAlert({ userId: 'u1' }),
    ).resolves.toBeUndefined();
  });
});
