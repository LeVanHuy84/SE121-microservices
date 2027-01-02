import 'reflect-metadata';
import { of } from 'rxjs';
import { UserClientService } from './user-client.service';

describe('Chat UserClientService', () => {
  let redis: any;
  let userClient: any;
  let service: UserClientService;

  beforeEach(() => {
    redis = {
      hgetall: jest.fn(),
      hmset: jest.fn().mockResolvedValue('OK'),
      expire: jest.fn().mockResolvedValue(1),
    };
    userClient = { send: jest.fn() };
    service = new UserClientService(redis, userClient);
  });

  it('returns null for empty userId or missing remote user', async () => {
    expect(await service.getUserInfo('')).toBeNull();

    redis.hgetall.mockResolvedValueOnce({});
    userClient.send.mockReturnValueOnce(of({}));
    expect(await service.getUserInfo('u-missing')).toBeNull();
  });

  it('returns cached user profile on hit', async () => {
    redis.hgetall.mockResolvedValueOnce({
      firstName: 'An',
      lastName: 'Nguyen',
      avatarUrl: 'https://img/a.png',
    });
    const res = await service.getUserInfo('u1');
    expect(res).toEqual({
      id: 'u1',
      firstName: 'An',
      lastName: 'Nguyen',
      avatarUrl: 'https://img/a.png',
    });
    expect(userClient.send).not.toHaveBeenCalled();
  });

  it('fetches from user service and caches on miss', async () => {
    redis.hgetall.mockResolvedValueOnce({});
    userClient.send.mockReturnValueOnce(
      of({
        u2: { id: 'u2', firstName: 'Binh', lastName: 'Le', avatarUrl: 'b.png' },
      }),
    );
    const res = await service.getUserInfo('u2');
    expect(res?.firstName).toBe('Binh');
    expect(redis.hmset).toHaveBeenCalledWith('user:profile:u2', {
      firstName: 'Binh',
      lastName: 'Le',
      avatarUrl: 'b.png',
    });
    expect(redis.expire).toHaveBeenCalledWith('user:profile:u2', 300);
  });

  it('fetches relationship status directly from user service', async () => {
    userClient.send.mockReturnValueOnce(of({ status: 'BLOCKED' }));

    const res = await service.getRelationshipStatus('u1', 'u2');

    expect(res).toEqual({ status: 'BLOCKED' });
    expect(userClient.send).toHaveBeenCalledWith('get_relationship_status', {
      userId: 'u1',
      targetId: 'u2',
    });
  });
});
