import 'reflect-metadata';
import { ConversationActivityService } from './conversation-activity.service';

describe('ConversationActivityService', () => {
  const makePipeline = () => ({
    get: jest.fn().mockReturnThis(),
    exec: jest.fn().mockResolvedValue([]),
  });

  let redis: any;
  let pipeline: ReturnType<typeof makePipeline>;
  let service: ConversationActivityService;

  beforeEach(() => {
    pipeline = makePipeline();
    redis = {
      smembers: jest.fn(),
      srem: jest.fn().mockResolvedValue(1),
      pipeline: jest.fn(() => pipeline),
    };
    service = new ConversationActivityService(redis);
  });

  it('returns false when userId/conversationId missing or no sockets registered', async () => {
    expect(await service.isViewingConversation('', 'c1')).toBe(false);
    redis.smembers.mockResolvedValueOnce([]);
    expect(await service.isViewingConversation('u1', 'c1')).toBe(false);
  });

  it('detects active socket and removes stale sockets from Redis set', async () => {
    redis.smembers.mockResolvedValueOnce(['s1', 's2']);
    pipeline.exec.mockResolvedValueOnce([
      [null, 'c1'],
      [null, 'other-conv'],
    ]);
    expect(await service.isViewingConversation('u1', 'c1')).toBe(true);
    expect(redis.srem).toHaveBeenCalledWith('chat:activeConv:user:u1:c1', 's2');
  });

  it('filters receivers outside the conversation', async () => {
    jest
      .spyOn(service, 'isViewingConversation')
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);

    expect(
      await service.filterReceiversOutsideConversation(['u1', 'u2'], 'c1'),
    ).toEqual(['u2']);
  });
});
