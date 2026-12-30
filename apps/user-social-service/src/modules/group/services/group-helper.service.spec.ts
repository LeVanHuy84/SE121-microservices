import 'reflect-metadata';
import { RpcException } from '@nestjs/microservices';
import { GroupPrivacy, GroupRole } from '@repo/dtos';
import { GroupHelperService } from './group-helper.service';

describe('GroupHelperService', () => {
  it('computes user permissions and throws 404 if group missing', async () => {
    const db = {
      select: jest.fn().mockReturnThis(),
      from: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      limit: jest
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ id: 'g1', privacy: GroupPrivacy.PUBLIC }])
        .mockResolvedValueOnce([{ requiredPostApproval: true }])
        .mockResolvedValueOnce([
          { role: GroupRole.ADMIN, customPermissions: ['CUSTOM'] },
        ]),
    };
    const cache = {
      getBatch: jest.fn(),
      setBatch: jest.fn(),
      setNotFoundBatch: jest.fn(),
    };
    const service = new GroupHelperService(db as any, cache as any);

    await expect(service.getGroupUserPermissions('u1', 'g1')).rejects.toThrow(
      RpcException,
    );

    const perms = await service.getGroupUserPermissions('u1', 'g1');
    expect(perms.isMember).toBe(true);
    expect(perms.requireApproval).toBe(true);
    expect(perms.role).toBe(GroupRole.ADMIN);
    expect(perms.permissions).toContain('CUSTOM');
  });

  it('batches group info from cache and DB, caching NOT_FOUND misses', async () => {
    const db = {
      select: jest.fn().mockReturnThis(),
      from: jest.fn().mockReturnThis(),
      where: jest
        .fn()
        .mockResolvedValue([
          { id: 'g2', name: 'Group 2', avatar: { url: 'https://a/2.png' } },
        ]),
    };
    const cache = {
      getBatch: jest.fn().mockResolvedValue(
        new Map<string, any>([
          ['g1', { id: 'g1', name: 'Group 1', avatarUrl: 'https://a/1.png' }],
          ['g4', 'NOT_FOUND'],
        ]),
      ),
      setBatch: jest.fn().mockResolvedValue(undefined),
      setNotFoundBatch: jest.fn().mockResolvedValue(undefined),
    };
    const service = new GroupHelperService(db as any, cache as any);

    expect(await service.getGroupsBatchInfo([])).toEqual([]);

    const result = await service.getGroupsBatchInfo(['g1', 'g2', 'g3', 'g4']);
    expect(result).toHaveLength(2);
    expect(cache.setBatch).toHaveBeenCalledWith([
      { id: 'g2', name: 'Group 2', avatarUrl: 'https://a/2.png' },
    ]);
    expect(cache.setNotFoundBatch).toHaveBeenCalledWith(['g3']);
  });
});
