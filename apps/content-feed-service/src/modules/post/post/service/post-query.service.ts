import { Inject, Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { plainToInstance } from "class-transformer";
import {
  Audience,
  CursorPageResponse,
  EditHistoryReponseDTO,
  GetGroupPostQueryDTO,
  GetPostQueryDTO,
  GroupInfoDTO,
  GroupPermission,
  GroupPrivacy,
  PostGroupStatus,
  PostResponseDTO,
  PostSnapshotDTO,
  ReactionType,
  TargetType,
} from "@repo/dtos";
import { ClientProxy, RpcException } from "@nestjs/microservices";
import { firstValueFrom, lastValueFrom } from "rxjs";
import { Reaction } from "src/entities/reaction.entity";
import { Post } from "src/entities/post.entity";
import { PostCacheService } from "./post-cache.service";
import { PostShortenMapper } from "../post-shorten.mapper";
import { ReactionService } from "../../reaction/reaction.service";

@Injectable()
export class PostQueryService {
  constructor(
    @InjectRepository(Post) private readonly postRepo: Repository<Post>,
    @InjectRepository(Reaction)
    private readonly reactionRepo: Repository<Reaction>,
    @Inject("USER_SOCIAL_SERVICE")
    private readonly userSocialClient: ClientProxy,
    private readonly postCache: PostCacheService,
    private readonly reactionService: ReactionService,
  ) {}

  // ----------------------------------------
  // 🔍 Lấy post theo ID
  // ----------------------------------------
  async findById(
    userRequestId: string,
    postId: string,
  ): Promise<PostResponseDTO> {
    const post = await this.postCache.getPost(postId);
    if (!post || post.isDeleted)
      throw new RpcException({
        statusCode: 404,
        message: "Post not found",
      });

    const [_, userReaction] = await Promise.all([
      this.ensureCanViewPost(userRequestId, post),
      this.reactionRepo.findOne({
        where: {
          userId: userRequestId,
          targetType: TargetType.POST,
          targetId: postId,
        },
        select: ["reactionType"],
      }),
    ]);

    let group: GroupInfoDTO | undefined;
    if (post.groupId) {
      const groups = await firstValueFrom(
        this.userSocialClient.send<GroupInfoDTO[]>("get_group_info_batch", [
          post.groupId,
        ]),
      );
      if (groups.length === 0) {
        throw new RpcException({
          statusCode: 404,
          message: "Group not found",
        });
      }
      group = groups[0];
    }

    const dto = plainToInstance(PostResponseDTO, post, {
      excludeExtraneousValues: true,
    });
    dto.group = group;
    dto.reactedType = userReaction?.reactionType;
    return dto;
  }

  // ----------------------------------------
  // 🧍‍♂️ 1️⃣ Bài viết của chính mình
  // ----------------------------------------
  async getMyPosts(
    currentUserId: string,
    query: GetPostQueryDTO,
  ): Promise<CursorPageResponse<PostSnapshotDTO>> {
    const qb = this.buildPostQuery(query)
      .where("p.userId = :userId", { userId: currentUserId })
      .andWhere("p.groupId IS NULL")
      .andWhere("p.isDeleted = false");

    const ids = await qb
      .select(["p.id", "p.createdAt", "p.isDeleted"])
      .getMany();
    if (ids.length === 0) return new CursorPageResponse([], null, false);

    const hasNextPage = ids.length > query.limit;
    if (hasNextPage) ids.pop(); // bỏ bản ghi dư ra
    const postIds = ids.map((p) => p.id);

    const posts = await this.postCache.getPostsBatch(postIds);
    if (!posts.length) return new CursorPageResponse([], null, false);

    return this.buildPagedPostResponse(
      currentUserId,
      posts,
      hasNextPage,
      postIds,
    );
  }

  // ----------------------------------------
  // 🌍 2️⃣ Bài viết của người khác (tuỳ quan hệ)
  // ----------------------------------------
  async getUserPosts(
    userId: string,
    currentUserId: string,
    query: GetPostQueryDTO,
  ): Promise<CursorPageResponse<PostSnapshotDTO>> {
    const relation = await this.postCache.getRelationship(
      currentUserId,
      userId,
      async () => {
        const res = await lastValueFrom(
          this.userSocialClient.send("get_relationship_status", {
            userId: currentUserId,
            targetId: userId,
          }),
        );
        return typeof res === "string" ? res : (res?.status ?? "NONE");
      },
    );

    const qb = this.buildPostQuery(query)
      .where("p.userId = :userId", { userId })
      .andWhere("p.groupId IS NULL")
      .andWhere("p.isDeleted = false");

    if (userId === currentUserId) {
      // chính mình → xem hết
    } else if (["BLOCKED", "BLOCKED_BY"].includes(relation)) {
      return new CursorPageResponse([], null, false);
    } else if (relation === "FRIEND") {
      qb.andWhere("p.audience IN (:...audiences)", {
        audiences: [Audience.PUBLIC, Audience.FRIENDS],
      });
    } else {
      qb.andWhere("p.audience = :audience", { audience: Audience.PUBLIC });
    }

    const ids = await qb
      .select(["p.id", "p.createdAt", "p.isDeleted"])
      .getMany();
    if (ids.length === 0) return new CursorPageResponse([], null, false);

    const hasNextPage = ids.length > query.limit;
    if (hasNextPage) ids.pop();
    const postIds = ids.map((p) => p.id);

    const posts = await this.postCache.getPostsBatch(postIds);
    if (!posts.length) return new CursorPageResponse([], null, false);
    return this.buildPagedPostResponse(
      currentUserId,
      posts,
      hasNextPage,
      postIds,
    );
  }

  // ----------------------------------------
  // Get group posts
  // ----------------------------------------
  async getGroupPost(
    groupId: string,
    userId: string,
    query: GetGroupPostQueryDTO,
  ): Promise<CursorPageResponse<PostSnapshotDTO>> {
    const memberInfo = await this.postCache.getGroupUserPermission(
      userId,
      groupId,
    );
    const status = query.status || PostGroupStatus.PUBLISHED;

    // Nếu là bài đã duyệt
    if (status === PostGroupStatus.PUBLISHED) {
      if (memberInfo.privacy === GroupPrivacy.PRIVATE && !memberInfo.isMember) {
        throw new RpcException({
          statusCode: 403,
          message: "User is not a member of the group",
        });
      }
    } else {
      const canReview = memberInfo.permissions.includes(
        GroupPermission.APPROVE_POST,
      );
      if (!canReview) {
        throw new RpcException({
          statusCode: 403,
          message: "No permission to view pending/rejected posts",
        });
      }
    }

    const qb = this.buildPostQuery(query)
      .innerJoin("p.postGroupInfo", "pgi")
      .where("p.groupId = :groupId", { groupId })
      .andWhere("pgi.status = :status", { status })
      .andWhere("p.isDeleted = false");

    const ids = await qb
      .select(["p.id", "p.createdAt", "p.isDeleted"])
      .getMany();
    if (ids.length === 0) return new CursorPageResponse([], null, false);

    const hasNextPage = ids.length > query.limit;
    if (hasNextPage) ids.pop();
    const postIds = ids.map((p) => p.id);

    const posts = await this.postCache.getPostsBatch(postIds);
    if (!posts.length) return new CursorPageResponse([], null, false);

    return this.buildPagedPostResponse(userId, posts, hasNextPage, postIds);
  }

  // ----------------------------------------
  // 🗂 Lấy nhiều post theo listId
  // ----------------------------------------
  async getPostBatch(
    currentUserId: string,
    postIds: string[],
  ): Promise<PostSnapshotDTO[]> {
    if (!postIds.length) return [];

    const posts = await this.postCache.getPostsBatch(postIds);
    if (!posts.length) return [];

    const reactionMap = await this.getReactedTypesBatch(currentUserId, postIds);

    const postDTOs = PostShortenMapper.toPostSnapshotDTOs(posts, reactionMap);

    // 🔥 SHARE PATTERN: rebuild theo postIds
    const dtoMap = new Map(postDTOs.map((dto) => [dto.postId, dto]));

    return postIds
      .map((id) => dtoMap.get(id))
      .filter((dto): dto is PostSnapshotDTO => !!dto);
  }

  async getPostEditHistories(
    userId: string,
    postId: string,
  ): Promise<EditHistoryReponseDTO[]> {
    const postEdit = await this.postRepo.findOne({
      where: { id: postId },
      relations: { editHistories: true },
    });
    if (!postEdit)
      throw new RpcException({
        statusCode: 404,
        message: "Post not found",
      });

    return plainToInstance(
      EditHistoryReponseDTO,
      postEdit.editHistories || [],
      {
        excludeExtraneousValues: true,
      },
    );
  }

  // ----------------------------------------
  // ⚙️ Helpers chung
  // ----------------------------------------
  private buildPostQuery(query: GetPostQueryDTO) {
    const { cursor, limit, feeling, mainEmotion } = query;
    const qb = this.postRepo
      .createQueryBuilder("p")
      .where("p.isDeleted = false")
      .orderBy("p.createdAt", "DESC")
      .take(limit + 1); // lấy dư 1 record để xác định hasNextPage

    if (cursor) {
      qb.andWhere("p.createdAt < :cursor", { cursor });
    }

    if (feeling) qb.andWhere("p.feeling = :feeling", { feeling });
    if (mainEmotion)
      qb.andWhere("p.mainEmotion = :mainEmotion", { mainEmotion });
    return qb;
  }

  private async buildPagedPostResponse(
    currentUserId: string,
    posts: Post[],
    hasNextPage: boolean,
    postIds?: string[],
  ): Promise<CursorPageResponse<PostSnapshotDTO>> {
    const reactionMap = await this.getReactedTypesBatch(
      currentUserId,
      posts.map((p) => p.id),
    );

    let postDTOs = PostShortenMapper.toPostSnapshotDTOs(posts, reactionMap);

    if (postIds?.length) {
      const dtoMap = new Map(postDTOs.map((dto) => [dto.postId, dto]));
      postDTOs = postIds
        .map((id) => dtoMap.get(id))
        .filter((dto): dto is PostSnapshotDTO => !!dto);
    }

    let nextCursor: string | null = null;
    if (hasNextPage && posts.length > 0) {
      const lastPost = posts[posts.length - 1];
      const createdAt =
        lastPost.createdAt instanceof Date
          ? lastPost.createdAt
          : new Date(lastPost.createdAt);

      nextCursor = createdAt.toISOString();
    }

    return new CursorPageResponse(postDTOs, nextCursor, hasNextPage);
  }

  private async getReactedTypesBatch(
    userId: string,
    postIds: string[],
  ): Promise<Map<string, ReactionType>> {
    if (!postIds.length) return new Map();
    const record = await this.reactionService.getReactedTypesBatch(
      userId,
      TargetType.POST,
      postIds,
    );
    return new Map(Object.entries(record));
  }

  async ensureCanViewPost(userId: string, post: Post): Promise<void> {
    if (post.groupId) {
      await this.ensureCanViewGroupPost(userId, post);
    } else {
      await this.ensureCanViewUserPost(userId, post);
    }
  }

  private async ensureCanViewGroupPost(
    userId: string,
    post: Post,
  ): Promise<void> {
    const groupId = post.groupId;

    const memberInfo = await this.postCache.getGroupUserPermission(
      userId,
      groupId,
    );

    // Nếu post đã publish
    if (post.postGroupInfo?.status === PostGroupStatus.PUBLISHED) {
      if (memberInfo.privacy === GroupPrivacy.PRIVATE && !memberInfo.isMember) {
        throw new RpcException({
          statusCode: 403,
          message: "User is not a member of the group",
        });
      }
      return;
    }

    // Post chưa duyệt / bị reject
    const canReview = memberInfo.permissions.includes(
      GroupPermission.APPROVE_POST,
    );

    if (!canReview) {
      throw new RpcException({
        statusCode: 403,
        message: "No permission to view this group post",
      });
    }
  }

  private async ensureCanViewUserPost(
    userId: string,
    post: Post,
  ): Promise<void> {
    if (post.userId === userId) return;

    const relation = await this.postCache.getRelationship(
      userId,
      post.userId,
      async () => {
        const res = await lastValueFrom(
          this.userSocialClient.send("get_relationship_status", {
            userId,
            targetId: post.userId,
          }),
        );
        return typeof res === "string" ? res : (res?.status ?? "NONE");
      },
    );

    if (["BLOCKED", "BLOCKED_BY"].includes(relation))
      throw new RpcException({
        statusCode: 403,
        message: "Forbidden: You are blocked",
      });

    if (post.audience === Audience.ONLY_ME)
      throw new RpcException({
        statusCode: 403,
        message: "Forbidden: Private post",
      });

    if (post.audience === Audience.FRIENDS && relation !== "FRIEND")
      throw new RpcException({
        statusCode: 403,
        message: "Forbidden: Friends only",
      });
  }
}
