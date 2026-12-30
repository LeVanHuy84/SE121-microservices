import 'reflect-metadata';
import { of, throwError } from 'rxjs';
import { GroupClientService } from './group-client.service';

describe('GroupClientService', () => {
  it('returns cached groups and fetches misses via RPC', async () => {
    const readPipeline = {
      hgetall: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([
        [null, { name: 'Calm', avatarUrl: 'https://img/g1.png' }],
        [null, {}],
      ]),
    };
    const writePipeline = {
      hset: jest.fn().mockReturnThis(),
      expire: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([]),
    };
    const redis = {
      pipeline: jest
        .fn()
        .mockReturnValueOnce(readPipeline)
        .mockReturnValueOnce(writePipeline),
    };
    const client = {
      send: jest
        .fn()
        .mockReturnValue(of([{ id: 'g2', name: 'Focus', avatarUrl: '' }])),
    };
    const service = new GroupClientService(redis as any, client as any);

    expect((await service.getGroupInfos([])).size).toBe(0);
    const map = await service.getGroupInfos(['g1', 'g2', 'g1']);
    expect(map.get('g1')?.name).toBe('Calm');
    expect(map.get('g2')?.name).toBe('Focus');
    expect(writePipeline.hset).toHaveBeenCalled();
  });

  it('handles RPC failure gracefully', async () => {
    const redis = {
      pipeline: jest.fn().mockReturnValue({
        hgetall: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue(null),
      }),
    };
    const client = {
      send: jest.fn().mockReturnValue(throwError(() => new Error('RPC down'))),
    };
    const service = new GroupClientService(redis as any, client as any);

    const map = await service.getGroupInfos(['g1']);
    expect(map.size).toBe(0);
  });
});
