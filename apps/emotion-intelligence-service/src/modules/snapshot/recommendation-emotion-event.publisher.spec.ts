import 'reflect-metadata';
import { EmotionTimeWindow } from '@repo/dtos';
import { RecommendationEmotionEventPublisher } from './recommendation-emotion-event.publisher';

describe('RecommendationEmotionEventPublisher', () => {
  let snapshotRepository: any;
  let publisher: RecommendationEmotionEventPublisher;
  let producer: any;

  beforeEach(() => {
    snapshotRepository = {
      getLatestSnapshot: jest.fn(),
    };
    producer = {
      send: jest.fn().mockResolvedValue(undefined),
      disconnect: jest.fn().mockResolvedValue(undefined),
    };
    publisher = new RecommendationEmotionEventPublisher(snapshotRepository);
  });

  it('no-ops when producer is not connected', async () => {
    await publisher.handleSnapshotUpdated({
      userId: 'u1',
      timestamp: '2026-12-30T00:00:00Z',
    });
    expect(snapshotRepository.getLatestSnapshot).not.toHaveBeenCalled();
  });

  it('skips blank userId or missing snapshot', async () => {
    (publisher as any).producer = producer;
    await publisher.handleSnapshotUpdated({
      userId: '   ',
      timestamp: '2026-12-30T00:00:00Z',
    });
    expect(snapshotRepository.getLatestSnapshot).not.toHaveBeenCalled();

    snapshotRepository.getLatestSnapshot.mockResolvedValueOnce(null);
    await publisher.handleSnapshotUpdated({
      userId: 'u1',
      timestamp: '2026-12-30T00:00:00Z',
    });
    expect(producer.send).not.toHaveBeenCalled();
  });

  it('publishes dominant emotion profile payload to Kafka', async () => {
    (publisher as any).producer = producer;
    const createdAt = new Date('2026-12-30T00:00:00.000Z');
    snapshotRepository.getLatestSnapshot.mockResolvedValueOnce({
      riskScore: 0.72,
      negativeRatio: 0.65,
      emotionDistribution: { joy: 0.1, sadness: 0.7, anger: 0.2 },
      createdAt,
    });

    await publisher.handleSnapshotUpdated({
      userId: 'u1',
      timestamp: '2026-12-30T00:00:00Z',
    });
    expect(snapshotRepository.getLatestSnapshot).toHaveBeenCalledWith(
      'u1',
      EmotionTimeWindow.SEVEN_DAYS,
    );
    expect(producer.send).toHaveBeenCalledWith({
      topic: expect.any(String),
      messages: [
        {
          key: 'u1',
          value: expect.stringContaining('"dominantEmotion":"sadness"'),
        },
      ],
    });
  });

  it('disconnects producer on module destroy', async () => {
    (publisher as any).producer = producer;
    await publisher.onModuleDestroy();
    expect(producer.disconnect).toHaveBeenCalled();
    expect((publisher as any).producer).toBeNull();
  });
});
