import 'reflect-metadata';
import { CacheLayerService } from './cache-layer.service';

describe('CacheLayerService', () => {
  const createMockRedis = () => {
    const pipeline = {
      setex: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([]),
    };
    const redis = {
      mget: jest.fn().mockResolvedValue([]),
      pipeline: jest.fn().mockReturnValue(pipeline),
      del: jest.fn().mockResolvedValue(1),
    };
    return { redis, pipeline };
  };

  it('caches, reads, skips bad JSON, and deletes post snapshots', async () => {
    const { redis, pipeline } = createMockRedis();
    const service = new CacheLayerService(redis as any);

    expect((await service.getPostBatch([])).size).toBe(0);
    redis.mget.mockResolvedValueOnce([
      JSON.stringify({ postId: 'p1', content: 'hi' }),
      '{bad-json',
    ]);
    const map = await service.getPostBatch(['p1', 'p2', 'p1']);
    expect(map.get('p1')).toEqual({ postId: 'p1', content: 'hi' });
    expect(map.has('p2')).toBe(false);

    await service.setPostBatch([]);
    await service.setPostBatch([{ postId: 'p1' } as any, {} as any]);
    expect(pipeline.setex).toHaveBeenCalledTimes(1);

    await service.delPost('');
    await service.delPost('p1');
    await service.delPostBatch([]);
    await service.delPostBatch(['p1', 'p2']);
    expect(redis.del).toHaveBeenCalledTimes(2);
  });

  it('caches, reads, skips bad JSON, and deletes share snapshots', async () => {
    const { redis, pipeline } = createMockRedis();
    const service = new CacheLayerService(redis as any);

    expect((await service.getShareBatch([])).size).toBe(0);
    redis.mget.mockResolvedValueOnce([
      JSON.stringify({ shareId: 's1' }),
      '{bad',
    ]);
    const map = await service.getShareBatch(['s1', 's2']);
    expect(map.get('s1')).toEqual({ shareId: 's1' });
    expect(map.has('s2')).toBe(false);

    await service.setShareBatch([{ shareId: 's1' } as any]);
    expect(pipeline.setex).toHaveBeenCalledTimes(1);

    await service.delShare('s1');
    await service.delShareBatch(['s1']);
    expect(redis.del).toHaveBeenCalledTimes(2);
  });
});
