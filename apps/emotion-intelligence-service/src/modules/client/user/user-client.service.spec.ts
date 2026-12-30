import 'reflect-metadata';
import { of, throwError } from 'rxjs';
import { UserClientService } from './user-client.service';

describe('UserClientService', () => {
  const makePipeline = () => ({
    hgetall: jest.fn().mockReturnThis(),
    exec: jest.fn().mockResolvedValue([]),
  });

  let redis: any;
  let pipeline: ReturnType<typeof makePipeline>;
  let userClient: any;
  let service: UserClientService;

  beforeEach(() => {
    pipeline = makePipeline();
    redis = {
      hgetall: jest.fn(),
      hmset: jest.fn().mockResolvedValue('OK'),
      expire: jest.fn().mockResolvedValue(1),
      pipeline: jest.fn(() => pipeline),
    };
    userClient = {
      send: jest.fn(),
    };
    service = new UserClientService(redis, userClient);
  });

  it('returns opted-in user IDs and falls back to empty set on error', async () => {
    expect((await service.getProactiveOptedInUserIds([])).size).toBe(0);

    userClient.send.mockReturnValueOnce(
      of([
        { id: 'u1', privacySettings: { allowProactiveIntervention: true } },
        { id: 'u2', privacySettings: { allowProactiveIntervention: false } },
      ]),
    );
    const opted = await service.getProactiveOptedInUserIds(['u1', 'u2']);
    expect(Array.from(opted)).toEqual(['u1']);

    userClient.send.mockReturnValueOnce(throwError(() => new Error('timeout')));
    expect((await service.getProactiveOptedInUserIds(['u1'])).size).toBe(0);
  });

  it('returns cached user info or fetches from RPC and caches', async () => {
    expect(await service.getUserInfo('')).toBeNull();

    redis.hgetall.mockResolvedValueOnce({
      firstName: 'An',
      lastName: 'Le',
      avatarUrl: 'a.png',
    });
    expect(await service.getUserInfo('u1')).toEqual({
      id: 'u1',
      firstName: 'An',
      lastName: 'Le',
      avatarUrl: 'a.png',
    });

    redis.hgetall.mockResolvedValueOnce({});
    userClient.send.mockReturnValueOnce(
      of({
        u2: {
          id: 'u2',
          firstName: 'Binh',
          lastName: 'Tran',
          avatarUrl: 'b.png',
        },
      }),
    );
    const fetched = await service.getUserInfo('u2');
    expect(fetched?.firstName).toBe('Binh');
    expect(redis.hmset).toHaveBeenCalledWith(
      'user:profile:u2',
      expect.any(Object),
    );
  });

  it('batches user info lookup combining cache hits and RPC misses', async () => {
    expect(await service.getUserInfos([])).toEqual({});

    pipeline.exec.mockResolvedValueOnce([
      [null, { firstName: 'An', lastName: 'Le', avatarUrl: '' }],
      [null, {}],
    ]);
    userClient.send.mockReturnValueOnce(
      of({
        u2: { id: 'u2', firstName: 'Binh', lastName: 'Tran', avatarUrl: '' },
      }),
    );
    const result = await service.getUserInfos(['u1', 'u2']);
    expect(Object.keys(result)).toEqual(['u1', 'u2']);
    expect(redis.hmset).toHaveBeenCalledTimes(1);
  });
});
