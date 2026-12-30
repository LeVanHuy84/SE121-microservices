import 'reflect-metadata';
import { GroupBufferService } from './group-buffer.service';

describe('GroupBufferService', () => {
  it('buffers, reads, clears, and scans all buffered member counts', async () => {
    const redis = {
      set: jest.fn().mockResolvedValue('OK'),
      get: jest.fn().mockResolvedValueOnce('12').mockResolvedValueOnce(null),
      del: jest.fn().mockResolvedValue(1),
      scan: jest
        .fn()
        .mockResolvedValueOnce(['1', ['group:memberCount:g1']])
        .mockResolvedValueOnce(['0', ['group:memberCount:g2']]),
      mget: jest.fn().mockResolvedValueOnce(['10', null]),
    };
    const service = new GroupBufferService(redis as any);

    await service.buffer('g1', 12);
    expect(redis.set).toHaveBeenCalledWith('group:memberCount:g1', '12');
    expect(await service.get('g1')).toBe(12);
    expect(await service.get('g2')).toBeNull();
    await service.clear('g1');
    expect(redis.del).toHaveBeenCalledWith('group:memberCount:g1');

    expect(await service.getAll()).toEqual({ g1: 10, g2: 0 });
    redis.scan.mockResolvedValueOnce(['0', []]);
    expect(await service.getAll()).toEqual({});
  });
});
