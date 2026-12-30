import 'reflect-metadata';
import { GroupJoinRequestQueryService } from './group-request-query.service';

describe('GroupJoinRequestQueryService', () => {
  it('filters join requests with cursor pagination by createdAt and id', async () => {
    const d1 = new Date('2026-01-02T00:00:00.000Z');
    const d2 = new Date('2026-01-01T00:00:00.000Z');
    const db = {
      select: jest.fn().mockReturnThis(),
      from: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      limit: jest
        .fn()
        .mockResolvedValueOnce([
          { id: 'r1', createdAt: d1 },
          { id: 'r2', createdAt: d2 },
        ])
        .mockResolvedValueOnce([
          { id: 'r3', createdAt: d1 },
          { id: 'r4', createdAt: d2 },
        ]),
    };
    const service = new GroupJoinRequestQueryService(db as any);

    const p1 = await service.filterRequests('g1', {
      limit: 1,
      status: 'PENDING' as any,
      cursor: d1.toISOString(),
      sortBy: 'createdAt',
      order: 'DESC',
    } as any);
    expect(p1.hasNextPage).toBe(true);
    expect(p1.nextCursor).toBe(d1.toISOString());

    const p2 = await service.filterRequests('g1', {
      limit: 1,
      cursor: 'r0',
      sortBy: 'id',
      order: 'ASC',
    } as any);
    expect(p2.hasNextPage).toBe(true);
    expect(p2.nextCursor).toBe('r3');
  });
});
