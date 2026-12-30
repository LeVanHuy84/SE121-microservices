import "reflect-metadata";
import { RpcException } from "@nestjs/microservices";
import { ReactionType, TargetType } from "@repo/dtos";
import { CommentQueryService } from "./comment-query.service";

describe("CommentQueryService", () => {
  const createDeps = () => {
    const qb = {
      where: jest.fn().mockReturnThis(),
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
    };
    const commentRepo = {
      findOne: jest.fn(),
      createQueryBuilder: jest.fn().mockReturnValue(qb),
    };
    const reactionRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      find: jest.fn().mockResolvedValue([]),
    };
    const commentCache = {
      getCachedComment: jest.fn().mockResolvedValue(null),
      setCachedComment: jest.fn().mockResolvedValue(undefined),
      getCachedCommentList: jest.fn().mockResolvedValue(null),
      setCachedCommentList: jest.fn().mockResolvedValue(undefined),
    };
    const service = new CommentQueryService(
      commentRepo as any,
      reactionRepo as any,
      commentCache as any,
    );
    return { service, qb, commentRepo, reactionRepo, commentCache };
  };

  it("finds comment by id with DB fallback and throws 404 when deleted/missing", async () => {
    const { service, commentRepo, reactionRepo, commentCache } = createDeps();

    commentRepo.findOne.mockResolvedValueOnce(null);
    await expect(service.findById("u1", "c1")).rejects.toThrow(RpcException);

    commentRepo.findOne.mockResolvedValueOnce({
      id: "c1",
      userId: "u1",
      isDeleted: false,
      content: "hi",
    });
    reactionRepo.findOne.mockResolvedValueOnce({
      reactionType: ReactionType.LIKE,
    });
    const dto = await service.findById("u1", "c1");
    expect(dto.isOwner).toBe(true);
    expect(dto.reactedType).toBe(ReactionType.LIKE);
    expect(commentCache.setCachedComment).toHaveBeenCalled();
  });

  it("returns cached list, DB list for parentId/rootId, and empty when missing criteria", async () => {
    const { service, qb, reactionRepo, commentCache } = createDeps();

    commentCache.getCachedCommentList.mockResolvedValueOnce([
      { id: "c1", userId: "u1", content: "cached" },
    ]);
    reactionRepo.find.mockResolvedValueOnce([
      { targetId: "c1", reactionType: ReactionType.LOVE },
    ]);
    const cachedPage = await service.findByQuery("u1", {
      page: 1,
      limit: 10,
      rootId: "p1",
      rootType: TargetType.POST,
    });
    expect(cachedPage.data).toHaveLength(1);
    expect(cachedPage.data[0].reactedType).toBe(ReactionType.LOVE);

    const empty = await service.findByQuery("u1", {
      page: 2,
      limit: 10,
    } as any);
    expect(empty.data).toEqual([]);

    qb.getManyAndCount.mockResolvedValueOnce([
      [{ id: "c2", userId: "u2", content: "db" }],
      1,
    ]);
    const dbPage = await service.findByQuery("u1", {
      page: 1,
      limit: 10,
      parentId: "c0",
    } as any);
    expect(dbPage.data).toHaveLength(1);
    expect(commentCache.setCachedCommentList).toHaveBeenCalled();
  });
});
