import { MessageCacheService } from './message-cache.service';

jest.mock('src/utils/mapping', () => ({
  populateAndMapMessage: jest.fn((doc: any) =>
    doc
      ? { _id: doc._id, createdAt: doc.createdAt ?? '2026-01-02T00:00:00.000Z' }
      : null,
  ),
}));

describe('MessageCacheService', () => {
  const makePipeline = () => ({
    set: jest.fn().mockReturnThis(),
    zadd: jest.fn().mockReturnThis(),
    zremrangebyrank: jest.fn().mockReturnThis(),
    expire: jest.fn().mockReturnThis(),
    del: jest.fn().mockReturnThis(),
    exec: jest.fn().mockResolvedValue([]),
  });

  let redis: any;
  let pipeline: ReturnType<typeof makePipeline>;
  let messageModel: any;
  let service: MessageCacheService;

  beforeEach(() => {
    pipeline = makePipeline();
    redis = {
      get: jest.fn(),
      set: jest.fn(),
      del: jest.fn(),
      eval: jest.fn(),
      exists: jest.fn(),
      mget: jest.fn(),
      zrem: jest.fn(),
      zrevrangebyscore: jest.fn(),
      pipeline: jest.fn(() => pipeline),
    };
    messageModel = {
      find: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue([]),
      }),
    };
    service = new MessageCacheService(redis, messageModel);
  });

  it('gets, sets (via lua eval), and removes message detail', async () => {
    redis.get.mockResolvedValueOnce(null);
    expect(await service.getMessageDetail('m1')).toBeNull();

    const dto: any = { _id: 'm1', createdAt: '2026-01-02T00:00:00.000Z' };
    redis.get.mockResolvedValueOnce(JSON.stringify(dto));
    expect(await service.getMessageDetail('m1')).toEqual(dto);

    await service.setMessageDetail(dto);
    expect(redis.eval).toHaveBeenCalledWith(
      expect.any(String),
      1,
      'msg:m1:detail',
      String(new Date('2026-01-02T00:00:00.000Z').getTime()),
      JSON.stringify(dto),
      expect.any(String),
    );

    await service.removeMessageDetail('m1');
    expect(redis.del).toHaveBeenCalledWith('msg:m1:detail');
  });

  it('manages empty flags', async () => {
    redis.exists.mockResolvedValueOnce(1).mockResolvedValueOnce(0);
    expect(await service.hasEmptyFlag('c1')).toBe(true);
    expect(await service.hasEmptyFlag('c1')).toBe(false);

    await service.markEmpty('c1', 45);
    expect(redis.set).toHaveBeenCalledWith(
      'conv:c1:messages:empty',
      '1',
      'EX',
      45,
    );

    await service.clearEmpty('c1');
    expect(redis.del).toHaveBeenCalledWith('conv:c1:messages:empty');
  });

  it('upserts and removes messages from conversation ZSET', async () => {
    await service.upsertMessageToConversationList('c1', {
      _id: 'm1',
      createdAt: '2026-01-02T00:00:00.000Z',
    } as any);
    expect(pipeline.zadd).toHaveBeenCalledWith(
      'conv:c1:messages:z',
      'GT',
      new Date('2026-01-02T00:00:00.000Z').getTime(),
      'm1',
    );
    expect(pipeline.zremrangebyrank).toHaveBeenCalledWith(
      'conv:c1:messages:z',
      0,
      -201,
    );

    await service.removeMessageFromConversation('c1', 'm1');
    expect(redis.zrem).toHaveBeenCalledWith('conv:c1:messages:z', 'm1');
  });

  it('returns null when page ZSET is empty', async () => {
    redis.zrevrangebyscore.mockResolvedValueOnce([]);
    expect(await service.getMessagesPage('c1', null, 10)).toBeNull();
  });

  it('loads page with pagination cursor, backfills missing from DB, and cleans stale IDs', async () => {
    redis.zrevrangebyscore.mockResolvedValueOnce(['m1', 'm2', 'm3', 'm4']);
    redis.mget.mockResolvedValueOnce([
      JSON.stringify({ _id: 'm1', createdAt: '2026-01-03T00:00:00.000Z' }),
      null,
      null,
    ]);
    messageModel.find.mockReturnValueOnce({
      exec: jest
        .fn()
        .mockResolvedValueOnce([
          { _id: 'm2', createdAt: '2026-01-02T00:00:00.000Z' },
        ]),
    });

    const page = await service.getMessagesPage('c1', '9999', 3);
    expect(redis.zrevrangebyscore).toHaveBeenCalledWith(
      'conv:c1:messages:z',
      '(9999',
      '-inf',
      'LIMIT',
      0,
      4,
    );
    expect(page?.items.map((m) => m._id)).toEqual(['m1', 'm2']);
    expect(page?.hasNext).toBe(true);
    expect(page?.nextCursor).toBe(
      String(new Date('2026-01-02T00:00:00.000Z').getTime()),
    );
    expect(redis.zrem).toHaveBeenCalledWith('conv:c1:messages:z', 'm3');
  });

  it('caches a batch of messages and skips empty array', async () => {
    await service.cacheMessages('c1', []);
    expect(redis.pipeline).not.toHaveBeenCalled();

    await service.cacheMessages('c1', [
      { _id: 'm1', createdAt: '2026-01-01T00:00:00.000Z' } as any,
      { _id: 'm2', createdAt: '2026-01-02T00:00:00.000Z' } as any,
    ]);
    expect(redis.pipeline).toHaveBeenCalledTimes(2);
    expect(pipeline.set).toHaveBeenCalledTimes(2);
    expect(pipeline.zadd).toHaveBeenCalledTimes(2);
  });

  it('clears conversation messages', async () => {
    await service.clearConversationMessages('c1');
    expect(pipeline.del).toHaveBeenCalledWith('conv:c1:messages:z');
    expect(pipeline.del).toHaveBeenCalledWith('conv:c1:messages:empty');
  });
});
