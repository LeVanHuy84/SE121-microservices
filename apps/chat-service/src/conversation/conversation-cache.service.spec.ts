import { ConversationCacheService } from './conversation-cache.service';

jest.mock('src/utils/mapping', () => ({
  populateAndMapConversation: jest.fn((doc: any) => ({
    _id: doc._id,
    participants: doc.participants ?? ['u1', 'u2'],
    hiddenFor: doc.hiddenFor ?? [],
    updatedAt: doc.updatedAt ?? '2026-01-02T00:00:00.000Z',
    createdAt: doc.createdAt ?? '2026-01-01T00:00:00.000Z',
  })),
}));

describe('ConversationCacheService', () => {
  const makePipeline = () => ({
    zadd: jest.fn().mockReturnThis(),
    zrem: jest.fn().mockReturnThis(),
    zremrangebyrank: jest.fn().mockReturnThis(),
    expire: jest.fn().mockReturnThis(),
    del: jest.fn().mockReturnThis(),
    exec: jest.fn().mockResolvedValue([]),
  });

  let redis: any;
  let pipeline: ReturnType<typeof makePipeline>;
  let conversationModel: any;
  let service: ConversationCacheService;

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
    conversationModel = {
      find: jest.fn().mockReturnValue({
        populate: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([]),
        }),
      }),
    };
    service = new ConversationCacheService(redis, conversationModel);
  });

  it('gets, sets (via lua eval), and removes conversation detail', async () => {
    redis.get.mockResolvedValueOnce(null);
    expect(await service.getConversationDetail('c1')).toBeNull();

    const dto: any = {
      _id: 'c1',
      participants: ['u1', 'u2'],
      updatedAt: '2026-01-02T00:00:00.000Z',
      syncVersion: 5,
    };
    redis.get.mockResolvedValueOnce(JSON.stringify(dto));
    expect(await service.getConversationDetail('c1')).toEqual(dto);

    await service.setConversationDetail(dto);
    expect(redis.eval).toHaveBeenCalledWith(
      expect.any(String),
      1,
      'conv:c1:detail',
      '5',
      JSON.stringify(dto),
      expect.any(String),
    );

    await service.removeConversationDetail('c1');
    expect(redis.del).toHaveBeenCalledWith('conv:c1:detail');
  });

  it('handles empty flag helpers', async () => {
    redis.exists.mockResolvedValueOnce(1).mockResolvedValueOnce(0);
    expect(await service.hasEmptyFlag('u1')).toBe(true);
    expect(await service.hasEmptyFlag('u1')).toBe(false);

    await service.markEmpty('u1', 30);
    expect(redis.set).toHaveBeenCalledWith(
      'user:u1:conversations:empty',
      '1',
      'EX',
      30,
    );

    await service.clearEmpty('u1');
    expect(redis.del).toHaveBeenCalledWith('user:u1:conversations:empty');
  });

  it('upserts visible conversation and removes hidden conversation from user list', async () => {
    await service.upsertConversationToUserList('u1', {
      _id: 'c1',
      hiddenFor: [],
      updatedAt: '2026-01-02T00:00:00.000Z',
    } as any);
    expect(pipeline.zadd).toHaveBeenCalledWith(
      'user:u1:conversations:z',
      'GT',
      new Date('2026-01-02T00:00:00.000Z').getTime(),
      'c1',
    );
    expect(pipeline.zremrangebyrank).toHaveBeenCalledWith(
      'user:u1:conversations:z',
      0,
      -101,
    );
    expect(pipeline.exec).toHaveBeenCalled();

    pipeline.zrem.mockClear();
    await service.upsertConversationToUserList('u1', {
      _id: 'c2',
      hiddenFor: ['u1'],
      updatedAt: '2026-01-02T00:00:00.000Z',
    } as any);
    expect(pipeline.zrem).toHaveBeenCalledWith('user:u1:conversations:z', 'c2');
  });

  it('returns null when ZSET is empty', async () => {
    redis.zrevrangebyscore.mockResolvedValueOnce([]);
    expect(await service.getUserConversationsPage('u1', null, 10)).toBeNull();
  });

  it('loads cached page, backfills missing from DB, drops stale and hidden items', async () => {
    redis.zrevrangebyscore.mockResolvedValueOnce(['c1', 'c2', 'c3', 'c4']);
    const c1 = {
      _id: 'c1',
      hiddenFor: [],
      updatedAt: '2026-01-03T00:00:00.000Z',
    };
    const c4Hidden = {
      _id: 'c4',
      hiddenFor: ['u1'],
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    redis.mget.mockResolvedValueOnce([
      JSON.stringify(c1),
      null,
      null,
      JSON.stringify(c4Hidden),
    ]);

    // c2 found in DB, c3 missing in DB
    conversationModel.find.mockReturnValueOnce({
      populate: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValueOnce([
          {
            _id: 'c2',
            participants: ['u1', 'u2'],
            updatedAt: '2026-01-02T00:00:00.000Z',
          },
        ]),
      }),
    });

    const page = await service.getUserConversationsPage('u1', '999999', 4);
    expect(redis.zrevrangebyscore).toHaveBeenCalledWith(
      'user:u1:conversations:z',
      '(999999',
      '-inf',
      'LIMIT',
      0,
      5,
    );
    expect(page?.items.map((x) => x._id)).toEqual(['c1', 'c2']);
    expect(page?.hasNext).toBe(false);
    expect(page?.nextCursor).toBeNull();
    expect(redis.zrem).toHaveBeenCalledWith('user:u1:conversations:z', 'c3');
    expect(redis.zrem).toHaveBeenCalledWith('user:u1:conversations:z', 'c4');
  });

  it('caches conversations for multiple users and removes globally', async () => {
    await service.cacheConversationsForUsers(
      ['u1', 'u2'],
      [
        {
          _id: 'c1',
          hiddenFor: ['u2'],
          updatedAt: '2026-01-02T00:00:00.000Z',
        } as any,
      ],
    );
    expect(redis.pipeline).toHaveBeenCalledTimes(2);
    expect(pipeline.zadd).toHaveBeenCalledTimes(1);
    expect(pipeline.zrem).toHaveBeenCalledWith('user:u2:conversations:z', 'c1');

    pipeline.del.mockClear();
    await service.removeConversationGlobally('c1', ['u1', 'u2']);
    expect(pipeline.del).toHaveBeenCalledWith('conv:c1:detail');
  });
});
