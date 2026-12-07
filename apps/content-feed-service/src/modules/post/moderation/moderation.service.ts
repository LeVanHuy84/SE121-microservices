import { Injectable } from "@nestjs/common";
import { RpcException } from "@nestjs/microservices";
import { InjectRepository } from "@nestjs/typeorm";
import {
  AdminModerationQuery,
  AppealStatus,
  CommentResponseDTO,
  ContentModerationDTO,
  FinalDecision,
  GetMyModerationQuery,
  ModerationAction,
  ModerationAppealResponseDTO,
  ModerationLabel,
  ModerationRecordDetailDTO,
  PageResponse,
  PostResponseDTO,
  ShareResponseDTO,
  SystemRole,
  TargetType,
  TrustLevel,
  UserTrustStatsDTO,
} from "@repo/dtos";
import { plainToInstance } from "class-transformer";
import { Comment } from "src/entities/comment.entity";
import { ContentModeration } from "src/entities/content-moderation.entity";
import { Post } from "src/entities/post.entity";
import { Share } from "src/entities/share.entity";
import { In, Repository } from "typeorm";
import { LogService } from "./log.service";

@Injectable()
export class ModerationService {
  constructor(
    @InjectRepository(ContentModeration)
    private readonly contentModerationRepository: Repository<ContentModeration>,
    @InjectRepository(Post) private readonly postRepository: Repository<Post>,
    @InjectRepository(Comment)
    private readonly commentRepository: Repository<Comment>,
    @InjectRepository(Share)
    private readonly shareRepository: Repository<Share>,
    private readonly logService: LogService,
  ) {}

  async getMyModerationRecords(
    userId: string,
    query: GetMyModerationQuery,
  ): Promise<PageResponse<ContentModerationDTO>> {
    const { targetType, action, page = 1, limit = 10 } = query;

    const where: any = { userId };
    if (targetType) {
      where.targetType = targetType;
    }
    if (action) {
      where.action = action;
    }

    const [records, total] =
      await this.contentModerationRepository.findAndCount({
        where,
        order: { createdAt: "DESC" },
        skip: (page - 1) * limit,
        take: limit,
      });

    // group ids
    const postIds: string[] = [];
    const commentIds: string[] = [];
    const shareIds: string[] = [];

    for (const r of records) {
      if (r.targetType === TargetType.POST) postIds.push(r.targetId);
      else if (r.targetType === TargetType.COMMENT) commentIds.push(r.targetId);
      else if (r.targetType === TargetType.SHARE) shareIds.push(r.targetId);
    }

    // batch query (FIX TYPE)
    const posts: Post[] = postIds.length
      ? await this.postRepository.find({
          where: { id: In(postIds) },
        })
      : [];

    const comments: Comment[] = commentIds.length
      ? await this.commentRepository.find({
          where: { id: In(commentIds) },
        })
      : [];

    const shares: Share[] = shareIds.length
      ? await this.shareRepository.find({
          where: { id: In(shareIds) },
        })
      : [];

    // map (FIX tuple type)
    const postMap = new Map<string, Post>(
      posts.map((p): [string, Post] => [p.id, p]),
    );

    const commentMap = new Map<string, Comment>(
      comments.map((c): [string, Comment] => [c.id, c]),
    );

    const shareMap = new Map<string, Share>(
      shares.map((s): [string, Share] => [s.id, s]),
    );

    // build response
    const items = records.map((r) => {
      let preview: ContentModerationDTO["targetPreview"] | undefined;

      if (r.targetType === TargetType.POST) {
        const post = postMap.get(r.targetId);
        preview = {
          content: post?.content?.slice(0, 100),
          imageUrl: post?.media?.[0],
        };
      }

      if (r.targetType === TargetType.COMMENT) {
        const comment = commentMap.get(r.targetId);
        preview = {
          content: comment?.content?.slice(0, 100),
          imageUrl: comment?.media,
        };
      }

      if (r.targetType === TargetType.SHARE) {
        const share = shareMap.get(r.targetId);
        preview = {
          content: share?.content?.slice(0, 100),
        };
      }

      return this.mapToContentModerationDTO(r, preview);
    });

    return new PageResponse(items, total, page, limit);
  }

  async getModerationRecordDetail(
    id: string,
    userId?: string,
    role?: SystemRole,
  ): Promise<ModerationRecordDetailDTO> {
    const moderation = await this.contentModerationRepository.findOne({
      where: { id },
      relations: ["appeals"],
    });

    if (!moderation) {
      throw new RpcException("Moderation record not found");
    }

    if (moderation.userId !== userId) {
      if (role !== SystemRole.ADMIN && role !== SystemRole.MODERATOR) {
        throw new RpcException("Access denied");
      }
    }

    let target: PostResponseDTO | CommentResponseDTO | ShareResponseDTO | null =
      null;

    if (moderation.targetType === TargetType.POST) {
      const post = await this.postRepository.findOne({
        where: { id: moderation.targetId },
      });
      target = plainToInstance(PostResponseDTO, post);
    }

    if (moderation.targetType === TargetType.COMMENT) {
      const comment = await this.commentRepository.findOne({
        where: { id: moderation.targetId },
      });
      target = plainToInstance(CommentResponseDTO, comment);
    }

    if (moderation.targetType === TargetType.SHARE) {
      const share = await this.shareRepository.findOne({
        where: { id: moderation.targetId },
      });
      target = plainToInstance(ShareResponseDTO, share);
    }

    return {
      moderation: this.mapToContentModerationDTO(moderation),
      target,
      appeals: plainToInstance(ModerationAppealResponseDTO, moderation.appeals),
    };
  }

  async getModerationRecordsByAdmin(
    query: AdminModerationQuery,
  ): Promise<PageResponse<ContentModerationDTO>> {
    const {
      targetType,
      action,
      finalDecision,
      fromDate,
      toDate,
      page = 1,
      limit = 10,
    } = query;

    const qb = this.contentModerationRepository.createQueryBuilder("cm");

    if (targetType) {
      qb.andWhere("cm.target_type = :targetType", { targetType });
    }

    if (action) {
      qb.andWhere("cm.action = :action", { action });
    }

    if (finalDecision) {
      const decisionUpper = String(finalDecision).toUpperCase();
      if (decisionUpper === "AUTO") {
        qb.andWhere("cm.final_decision IS NULL");
      } else if (decisionUpper === "MANUAL") {
        qb.andWhere("cm.final_decision IS NOT NULL");
      } else if (
        decisionUpper === "VIOLATION" ||
        decisionUpper === "NO_VIOLATION"
      ) {
        qb.andWhere("cm.final_decision = :finalDecision", {
          finalDecision: decisionUpper,
        });
      }
    }

    if (fromDate) {
      const from = new Date(fromDate);
      if (!isNaN(from.getTime())) {
        from.setHours(0, 0, 0, 0);
        qb.andWhere("cm.created_at >= :from", { from });
      } else {
        qb.andWhere("cm.created_at >= :fromDate", { fromDate });
      }
    }

    if (toDate) {
      const to = new Date(toDate);
      if (!isNaN(to.getTime())) {
        to.setHours(23, 59, 59, 999);
        qb.andWhere("cm.created_at <= :to", { to });
      } else {
        qb.andWhere("cm.created_at <= :toDate", { toDate });
      }
    }

    qb.orderBy("cm.created_at", "DESC")
      .skip((page - 1) * limit)
      .take(limit);

    const [records, total] = await qb.getManyAndCount();

    // =========================
    // attach preview
    // =========================

    const postIds: string[] = [];
    const commentIds: string[] = [];
    const shareIds: string[] = [];

    for (const r of records) {
      if (r.targetType === TargetType.POST) postIds.push(r.targetId);
      else if (r.targetType === TargetType.COMMENT) commentIds.push(r.targetId);
      else if (r.targetType === TargetType.SHARE) shareIds.push(r.targetId);
    }

    const [posts, comments, shares] = await Promise.all([
      postIds.length
        ? this.postRepository.find({ where: { id: In(postIds) } })
        : [],
      commentIds.length
        ? this.commentRepository.find({ where: { id: In(commentIds) } })
        : [],
      shareIds.length
        ? this.shareRepository.find({ where: { id: In(shareIds) } })
        : [],
    ]);

    const postMap = new Map<string, Post>(
      posts.map((p): [string, Post] => [p.id, p]),
    );

    const commentMap = new Map<string, Comment>(
      comments.map((c): [string, Comment] => [c.id, c]),
    );

    const shareMap = new Map<string, Share>(
      shares.map((s): [string, Share] => [s.id, s]),
    );

    const items = records.map((r) => {
      let preview: ContentModerationDTO["targetPreview"] | undefined;

      if (r.targetType === TargetType.POST) {
        const post = postMap.get(r.targetId);
        preview = {
          content: post?.content?.slice(0, 100),
          imageUrl: post?.media?.[0],
        };
      }

      if (r.targetType === TargetType.COMMENT) {
        const comment = commentMap.get(r.targetId);
        preview = {
          content: comment?.content?.slice(0, 100),
          imageUrl: comment?.media,
        };
      }

      if (r.targetType === TargetType.SHARE) {
        const share = shareMap.get(r.targetId);
        preview = {
          content: share?.content?.slice(0, 100),
        };
      }

      return this.mapToContentModerationDTO(r, preview);
    });

    return new PageResponse(items, total, page, limit);
  }

  async applyFinalDecision(
    moderationId: string,
    appealStatus: AppealStatus,
    isAppealProcess = false,
    moderatorId?: string,
  ): Promise<ContentModerationDTO> {
    const moderation = await this.contentModerationRepository.findOne({
      where: { id: moderationId },
    });

    if (!moderation) {
      throw new RpcException("Moderation record not found");
    }

    // =========================================================
    // determine final decision + content state
    // =========================================================

    const isApproved = appealStatus === AppealStatus.APPROVED;

    const finalDecision = isApproved
      ? FinalDecision.NO_VIOLATION
      : FinalDecision.VIOLATION;

    const isViolation = !isApproved;
    const isDeleted = !isApproved;

    // =========================================================
    // update target content
    // =========================================================

    if (moderation.targetType === TargetType.POST) {
      await this.postRepository.update(moderation.targetId, {
        isDeleted,
      });
    }

    if (moderation.targetType === TargetType.COMMENT) {
      await this.commentRepository.update(moderation.targetId, {
        isDeleted,
      });
    }

    if (moderation.targetType === TargetType.SHARE) {
      await this.shareRepository.update(moderation.targetId, {
        isDeleted,
      });
    }

    // =========================================================
    // update moderation final decision
    // =========================================================

    await this.contentModerationRepository.update(moderationId, {
      finalDecision,
      isViolation,
    });

    // =========================================================
    // return updated moderation
    // =========================================================

    const updatedModeration = await this.contentModerationRepository.findOne({
      where: { id: moderationId },
    });

    // Log the admin's final decision action (only for appeal process)
    if (!isAppealProcess) {
      await this.logService.logAdminFinalDecision(
        moderatorId!,
        moderationId,
        appealStatus,
      );
    }

    return this.mapToContentModerationDTO(updatedModeration!);
  }

  async getTargetContent(targetId: string, targetType: TargetType) {
    if (targetType === TargetType.POST) {
      const post = await this.postRepository.findOne({
        where: { id: targetId },
      });
      return post ? plainToInstance(PostResponseDTO, post) : null;
    } else if (targetType === TargetType.COMMENT) {
      const comment = await this.commentRepository.findOne({
        where: { id: targetId },
      });
      return comment ? plainToInstance(CommentResponseDTO, comment) : null;
    } else if (targetType === TargetType.SHARE) {
      const share = await this.shareRepository.findOne({
        where: { id: targetId },
      });
      return share ? plainToInstance(ShareResponseDTO, share) : null;
    }

    return null;
  }

  async getUserTrustStatsBatch(
    userIds: string[],
  ): Promise<Record<string, UserTrustStatsDTO>> {
    const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
    if (uniqueIds.length === 0) {
      return {};
    }

    const windowDays = 30;
    const cutoff = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);
    const severeLabels = new Set<ModerationLabel>([
      ModerationLabel.ILLEGAL_PORN,
      ModerationLabel.GRAPHIC_VIOLENCE,
      ModerationLabel.WEAPON_THREAT,
    ]);

    const rows = await this.contentModerationRepository
      .createQueryBuilder("m")
      .select([
        "m.userId",
        "m.action",
        "m.label",
        "m.createdAt",
      ])
      .where("m.userId IN (:...userIds)", { userIds: uniqueIds })
      .andWhere("m.action IN (:...actions)", {
        actions: [
          ModerationAction.HARD_BLOCK,
          ModerationAction.ALLOW_WITH_WARNING,
        ],
      })
      .andWhere("(m.finalDecision IS NULL OR m.finalDecision != :restored)", {
        restored: FinalDecision.NO_VIOLATION,
      })
      .getMany();

    const grouped = new Map<string, ContentModeration[]>();
    for (const id of uniqueIds) {
      grouped.set(id, []);
    }
    for (const row of rows) {
      grouped.get(row.userId)?.push(row);
    }

    const result: Record<string, UserTrustStatsDTO> = {};

    for (const [userId, records] of grouped.entries()) {
      let recentHardBlockCount = 0;
      let recentHateSpeechCount = 0;
      let recentSevereViolationCount = 0;
      let recentWarningCount = 0;

      let totalHardBlockCount = 0;
      let totalHateSpeechCount = 0;
      let totalWarningCount = 0;

      let hardBlockPenalty = 0;

      for (const r of records) {
        const isRecent = new Date(r.createdAt) >= cutoff;
        const isHateSpeech = r.label === ModerationLabel.HATE_SPEECH;
        const isSevere = r.label ? severeLabels.has(r.label) : false;

        if (r.action === ModerationAction.HARD_BLOCK) {
          totalHardBlockCount += 1;
          if (isHateSpeech) totalHateSpeechCount += 1;

          if (isRecent) {
            recentHardBlockCount += 1;
            if (isSevere) {
              recentSevereViolationCount += 1;
              hardBlockPenalty += 30;
            } else if (isHateSpeech) {
              recentHateSpeechCount += 1;
              hardBlockPenalty += 15;
            } else {
              hardBlockPenalty += 15;
            }
          }
        } else if (r.action === ModerationAction.ALLOW_WITH_WARNING) {
          totalWarningCount += 1;
          if (isRecent) {
            recentWarningCount += 1;
          }
        }
      }

      const warningPenalty = Math.min(15, recentWarningCount * 3);
      const trustScore = Math.max(0, 100 - hardBlockPenalty - warningPenalty);
      const trustLevel =
        trustScore >= 80
          ? TrustLevel.GOOD
          : trustScore >= 50
            ? TrustLevel.WARNING
            : TrustLevel.HIGH_RISK;

      result[userId] = {
        trustScore,
        trustLevel,
        windowDays,
        recentHardBlockCount,
        recentHateSpeechCount,
        recentSevereViolationCount,
        recentWarningCount,
        totalHardBlockCount,
        totalHateSpeechCount,
        totalWarningCount,
      };
    }

    return result;
  }

  private mapToContentModerationDTO(
    r: ContentModeration,
    preview?: ContentModerationDTO["targetPreview"],
  ): ContentModerationDTO {
    return {
      id: r.id,
      userId: r.userId,
      targetId: r.targetId,
      targetType: r.targetType,
      isViolation: r.isViolation,
      action: r.action,
      label: r.label,
      mentalHealthSupport: r.mentalHealthSupport,
      violations: r.violations || [],
      confidence: r.confidence,
      displayMessage: r.displayMessage,
      finalDecision: r.finalDecision,
      createdAt: r.createdAt,
      targetPreview: preview,
    };
  }
}
