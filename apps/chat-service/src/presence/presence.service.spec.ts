import 'reflect-metadata';
import { PresenceService } from './presence.service';

describe('PresenceService', () => {
  const createMockRedis = () => {
    const pipeline = {
      hmset: jest.fn().mockReturnThis(),
      expire: jest.fn().mockReturnThis(),
      zadd: jest.fn().mockReturnThis(),
      sadd: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      hgetall: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([]),
    };
    const sub = {
      subscribe: jest.fn().mockResolvedValue(1),
      on: jest.fn(),
      removeAllListeners: jest.fn(),
      disconnect: jest.fn(),
    };
    const redis = {
      duplicate: jest.fn().mockReturnValue(sub),
      hget: jest.fn().mockResolvedValue(null),
      eval: jest.fn().mockResolvedValue([0, 0]),
      zrangebyscore: jest.fn().mockResolvedValue([]),
      publish: jest.fn().mockResolvedValue(1),
      smembers: jest.fn().mockResolvedValue([]),
      pipeline: jest.fn().mockReturnValue(pipeline),
    };
    return { redis, sub, pipeline };
  };

  it('initializes and tears down subscriber cleanly', async () => {
    const { redis, sub } = createMockRedis();
    const service = new PresenceService(redis as any);

    await service.onModuleInit();
    expect(redis.duplicate).toHaveBeenCalled();
    expect(sub.subscribe).toHaveBeenCalledWith('presence:events');
    expect(sub.on).toHaveBeenCalledWith('message', expect.any(Function));

    await service.onModuleDestroy();
    expect(sub.removeAllListeners).toHaveBeenCalled();
    expect(sub.disconnect).toHaveBeenCalled();
  });

  it('handles HEARTBEAT event and publishes online update when previously offline', async () => {
    const { redis, sub, pipeline } = createMockRedis();
    redis.hget.mockResolvedValue('offline');
    const service = new PresenceService(redis as any);
    await service.onModuleInit();

    const handler = sub.on.mock.calls[0][1];
    handler(
      'presence:events',
      JSON.stringify({
        type: 'HEARTBEAT',
        userId: 'u1',
        ts: 1000,
        serverId: 'srv-1',
        connectionId: 'conn-1',
      }),
    );
    await new Promise((resolve) => setImmediate(resolve));

    expect(pipeline.hmset).toHaveBeenCalledWith('presence:user:u1', {
      status: 'online',
      lastSeen: '1000',
      lastServerId: 'srv-1',
    });
    expect(pipeline.set).toHaveBeenCalledTimes(2);
    expect(pipeline.exec).toHaveBeenCalled();
    expect(redis.publish).toHaveBeenCalledWith(
      'presence:updates',
      JSON.stringify({
        type: 'PRESENCE_UPDATE',
        userId: 'u1',
        status: 'online',
        lastSeen: 1000,
      }),
    );
  });

  it('ignores invalid JSON and handles DISCONNECT publishing offline when flag=1', async () => {
    const { redis, sub } = createMockRedis();
    const service = new PresenceService(redis as any);
    await service.onModuleInit();

    const handler = sub.on.mock.calls[0][1];
    await handler('other:channel', 'ignored');
    await handler('presence:events', '{bad-json');
    expect(redis.eval).not.toHaveBeenCalled();

    redis.eval.mockResolvedValue([1, 2000]);
    handler(
      'presence:events',
      JSON.stringify({
        type: 'DISCONNECT',
        userId: 'u1',
        connectionId: 'conn-1',
        ts: 2000,
      }),
    );
    await new Promise((resolve) => setImmediate(resolve));
    expect(redis.publish).toHaveBeenCalledWith(
      'presence:updates',
      JSON.stringify({
        type: 'PRESENCE_UPDATE',
        userId: 'u1',
        status: 'offline',
        lastSeen: 2000,
      }),
    );
  });

  it('sweeps stale zombies and marks them offline when lua returns flag=1', async () => {
    const { redis } = createMockRedis();
    redis.zrangebyscore.mockResolvedValue(['u1', 'u2']);
    redis.eval
      .mockResolvedValueOnce([1, 500])
      .mockResolvedValueOnce([0, 600]);
    const service = new PresenceService(redis as any);

    await service.sweepZombies();

    expect(redis.eval).toHaveBeenCalledTimes(2);
    expect(redis.publish).toHaveBeenCalledTimes(1);
    expect(redis.publish).toHaveBeenCalledWith(
      'presence:updates',
      JSON.stringify({
        type: 'PRESENCE_UPDATE',
        userId: 'u1',
        status: 'offline',
        lastSeen: 500,
      }),
    );
  });

  it('returns presence map and online users list', async () => {
    const { redis, pipeline } = createMockRedis();
    const service = new PresenceService(redis as any);

    expect(await service.getPresenceForUsers([])).toEqual({});

    pipeline.exec.mockResolvedValue([
      [null, { status: 'online', lastSeen: '1234', lastServerId: 's1' }],
      [null, {}],
    ]);
    const map = await service.getPresenceForUsers(['u1', 'u2']);
    expect(map).toEqual({
      u1: { status: 'online', lastSeen: 1234, serverId: 's1' },
      u2: { status: 'offline', lastSeen: null, serverId: null },
    });

    redis.smembers.mockResolvedValue(['u1', 'u2', 'u3']);
    expect(await service.getOnlineUsers(2)).toEqual(['u1', 'u2']);
  });
});
