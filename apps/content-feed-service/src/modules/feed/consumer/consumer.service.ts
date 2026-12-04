import { InjectRedis } from "@nestjs-modules/ioredis";
import { Injectable, Logger } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import {
  AnalysisEventType,
  AnalysisResultEvent,
  AnalysisResultEventPayload,
  Emotion,
  InteractionEventPayload,
  ModerationAction,
  ModerationLabel,
  RiskHintLevel,
  RootType,
  TargetType,
} from "@repo/dtos";
import { Redis } from "ioredis";
import { Model } from "mongoose";
import {
  EmotionFeature,
  PostSnapshot,
  PostSnapshotDocument,
} from "../mongo/schema/post-snapshot.schema";
import { ShareSnapshot } from "../mongo/schema/share-snapshot.schema";
import {
  normalizeEmotionEnum,
  normalizeEmotionScores,
} from "src/utils/emotion-normalizer";
import { AffinityService } from "../affinity/affinity.service";
import { FeedItem } from "../mongo/schema/feed-item.schema";
import { CacheLayerService } from "../cache-layer/cache-layer.service";

@Injectable()
export class ConsumerService {
  private readonly logger = new Logger(ConsumerService.name);

  constructor(
    @InjectModel(PostSnapshot.name)
    private readonly postModel: Model<PostSnapshotDocument>,

    @InjectModel(ShareSnapshot.name)
    private readonly shareModel: Model<ShareSnapshot>,

    @InjectModel(FeedItem.name)
    private readonly feedItemModel: Model<FeedItem>,

    @InjectRedis()
    private readonly redis: Redis,

    private readonly affinityService: AffinityService,
    private readonly cacheLayer: CacheLayerService,
  ) {}

  /**
   * Phương thức điều phối phân tích cảm xúc thống nhất (Unified Consumer)
   */
  async handleAnalysisResult(message: AnalysisResultEvent): Promise<void> {
    const { type, payload } = message;
    this.logger.debug(
      `Unified Consumer: Processing analysis event ${type} for target ${payload.targetId}`,
    );

    switch (type) {
      case AnalysisEventType.CREATED:
        await this.handleCreated(payload);
        break;

      case AnalysisEventType.UPDATED:
        await this.handleUpdated(payload);
        break;

      default:
        this.logger.warn(`Unknown analysis event type: ${type}`);
        break;
    }
  }

  async handleCreated(payload: AnalysisResultEventPayload) {
    if (payload.targetType !== TargetType.POST) return;

    if (payload.moderation?.action === ModerationAction.HARD_BLOCK) {
      await this.deletePostFromFeed(payload.targetId);
      return;
    }

    const isCrisisOrSelfHarm =
      payload.moderation?.label === ModerationLabel.SELF_HARM ||
      payload.moderation?.label === ModerationLabel.EMOTIONAL_CRISIS ||
      payload.moderation?.action === ModerationAction.ALLOW_WITH_SUPPORT ||
      payload.moderation?.mentalHealthSupport;

    if (isCrisisOrSelfHarm) {
      await this.deletePostFromTrending(payload.targetId);
    }

    await this.upsertEmotionFeature(payload);
  }

  async handleUpdated(payload: AnalysisResultEventPayload) {
    if (payload.targetType !== TargetType.POST) return;

    if (payload.moderation?.action === ModerationAction.HARD_BLOCK) {
      await this.deletePostFromFeed(payload.targetId);
      return;
    }

    const isCrisisOrSelfHarm =
      payload.moderation?.label === ModerationLabel.SELF_HARM ||
      payload.moderation?.label === ModerationLabel.EMOTIONAL_CRISIS ||
      payload.moderation?.action === ModerationAction.ALLOW_WITH_SUPPORT ||
      payload.moderation?.mentalHealthSupport;

    if (isCrisisOrSelfHarm) {
      await this.deletePostFromTrending(payload.targetId);
    }

    await this.upsertEmotionFeature(payload);
  }

  private async deletePostFromFeed(postId: string): Promise<void> {
    try {
      // 1. Xóa trong Mongo (PostSnapshot, FeedItem, ShareSnapshot)
      await Promise.all([
        this.postModel.deleteMany({ postId }),
        this.feedItemModel.deleteMany({ postId }),
        this.shareModel.deleteMany({ postId }),
      ]);

      // 2. Xóa trong Redis Trending & Caching
      const pipeline = this.redis.pipeline();
      pipeline.zrem("post:score", postId);
      pipeline.zrem("post:fresh", postId);
      pipeline.del(`post:meta:${postId}`);
      pipeline.del(`post:rank:${postId}`);
      pipeline.del(`post:engagement:${postId}`);
      pipeline.del(`emotion:post:${postId}`);
      pipeline.del(`share:post:${postId}`);

      for (const emotion of Object.values(Emotion)) {
        pipeline.zrem(`post:emotion:${emotion.toLowerCase()}:score`, postId);
        pipeline.zrem(`post:score:emotion:${emotion.toLowerCase()}`, postId);
      }

      await pipeline.exec();

      // 3. Xóa khỏi Cache Layer snapshot ngay lập tức
      await this.cacheLayer.delPost(postId);

      this.logger.log(
        `Deleted post ${postId} from personal feed, trending redis and cache layer due to HARD_BLOCK moderation`,
      );
    } catch (err) {
      this.logger.error(`Error deleting post ${postId} from feed`, err);
    }
  }

  private async deletePostFromTrending(postId: string): Promise<void> {
    try {
      const pipeline = this.redis.pipeline();
      pipeline.zrem("post:score", postId);
      pipeline.zrem("post:fresh", postId);
      pipeline.del(`post:meta:${postId}`);
      pipeline.del(`post:rank:${postId}`);
      pipeline.del(`post:engagement:${postId}`);
      pipeline.del(`emotion:post:${postId}`);

      for (const emotion of Object.values(Emotion)) {
        pipeline.zrem(`post:emotion:${emotion.toLowerCase()}:score`, postId);
        pipeline.zrem(`post:score:emotion:${emotion.toLowerCase()}`, postId);
      }

      await pipeline.exec();
      this.logger.log(
        `Removed crisis/self-harm post ${postId} from trending Redis while keeping for friends feed`,
      );
    } catch (err) {
      this.logger.error(
        `Error removing post ${postId} from trending redis`,
        err,
      );
    }
  }

  private async upsertEmotionFeature(
    payload: AnalysisResultEventPayload,
  ): Promise<void> {
    if (payload.targetType !== TargetType.POST) return;

    const newFeature = this.buildEmotionFeature(payload);
    const rawAction = payload.moderation?.action
      ? (String(payload.moderation.action)
          .toUpperCase()
          .replace(/-/g, "_") as ModerationAction)
      : undefined;
    const moderationAction =
      rawAction && Object.values(ModerationAction).includes(rawAction)
        ? rawAction
        : ModerationAction.ALLOW;

    const isCrisisOrSelfHarm =
      payload.moderation?.label === ModerationLabel.SELF_HARM ||
      payload.moderation?.label === ModerationLabel.EMOTIONAL_CRISIS ||
      moderationAction === ModerationAction.ALLOW_WITH_SUPPORT ||
      Boolean(payload.moderation?.mentalHealthSupport);

    const isWarning = moderationAction === ModerationAction.ALLOW_WITH_WARNING;

    const updateFields: Record<string, any> = {
      emotionFeature: newFeature,
    };

    if (payload.moderation) {
      updateFields.moderationAction = moderationAction;
      if (isCrisisOrSelfHarm) {
        updateFields.needsMentalSupport = true;
        updateFields.hasWarning = true;
        updateFields.warningReason =
          payload.moderation.displayMessage ||
          "Bài viết có thể chứa nội dung tự hại hoặc khủng hoảng tâm lý. Hãy liên hệ ngay để hỗ trợ bạn bè của bạn!";
      } else if (isWarning) {
        updateFields.needsMentalSupport = false;
        updateFields.hasWarning = true;
        updateFields.warningReason =
          payload.moderation.displayMessage ||
          "Nội dung của bạn có lưu ý về quy chuẩn cộng đồng.";
      } else {
        updateFields.needsMentalSupport = false;
        updateFields.hasWarning = false;
        updateFields.warningReason = null;
      }
    }

    /**
     * 1. UPDATE POST (atomic)
     */
    const updatedPost = await this.postModel.findOneAndUpdate(
      { postId: payload.targetId },
      {
        $set: updateFields,
      },
      {
        new: true, // trả về doc sau update
        projection: { userId: 1, groupId: 1, "emotionFeature.label": 1 },
      },
    );

    if (!updatedPost) return;

    const oldLabel = updatedPost.emotionFeature?.label;

    /**
     * 2. UPDATE FEED ITEM (KHÔNG CẦN CHECK)
     */
    await this.feedItemModel.updateMany(
      { postId: payload.targetId },
      {
        $set: {
          emotionLabel: newFeature.label,
        },
      },
    );

    /**
     * 3. REDIS (chỉ khi không có group)
     */
    // Invalidate post snapshot cache để phản ánh emotionFeature / warning mới
    await this.cacheLayer.delPost(payload.targetId);

    if (!updatedPost.groupId && !isCrisisOrSelfHarm) {
      const emotionKey = `emotion:post:${payload.targetId}`;

      await this.redis.pipeline().del(emotionKey).exec();

      await this.indexEmotionToRedis(
        payload.targetId,
        newFeature,
        updatedPost.userId,
        oldLabel,
      );
    }
  }

  async handleInteraction(payload: InteractionEventPayload): Promise<void> {
    const { userId, targetId, targetType, interactionType } = payload;

    try {
      const postId = await this.resolvePostId(targetId, targetType);
      if (!postId) return;

      const post = await this.postModel
        .findOne({ postId })
        .select("userId emotionFeature.primaryEmotion emotionFeature.label")
        .lean();

      if (!post) return;

      const category =
        post.emotionFeature?.primaryEmotion || post.emotionFeature?.label;
      if (!category) return;

      await this.affinityService.updateAffinity({
        userId,
        category,
        authorId: post.userId,
        type: interactionType,
      });
    } catch (err) {
      this.logger.error("handleInteraction error", err);
    }
  }

  private async resolvePostId(
    targetId: string,
    targetType: RootType,
  ): Promise<string | null> {
    if (targetType === RootType.POST) return targetId;

    const cacheKey = `share:post:${targetId}`;

    let postId = await this.redis.get(cacheKey);
    if (postId) return postId;

    const share = await this.shareModel
      .findOne({ shareId: targetId })
      .select("postId")
      .lean();

    if (!share) return null;

    postId = share.postId;

    await this.redis.set(cacheKey, postId, "EX", 86400);

    return postId;
  }

  private buildEmotionFeature(
    payload: AnalysisResultEventPayload,
  ): EmotionFeature {
    const normalizedLabel = normalizeEmotionEnum(payload.primaryEmotion);
    const normalizedScores = normalizeEmotionScores(payload.scores);

    return {
      primaryEmotion: payload.primaryEmotion,
      secondaryEmotions: payload.secondaryEmotions || [],
      label: normalizedLabel,
      confidence: payload.confidence,
      scores: normalizedScores,
      isSarcasmOrConflict: payload.isSarcasmOrConflict ?? false,
      mentalHealthRiskLevel: payload.mentalHealthRiskLevel ?? "none",
    };
  }

  private async indexEmotionToRedis(
    postId: string,
    emotionFeature: EmotionFeature,
    userId: string,
    oldLabel?: string,
  ) {
    const exists = await this.redis.zscore("post:score", postId);
    if (!exists) return;

    const {
      label,
      primaryEmotion,
      secondaryEmotions,
      confidence,
      scores,
      isSarcasmOrConflict,
      mentalHealthRiskLevel,
    } = emotionFeature;

    const normalizedLabel = normalizeEmotionEnum(primaryEmotion || label);

    const pipeline = this.redis.pipeline();

    // ------------------------------
    // 🔥 REMOVE old emotion index
    // ------------------------------
    if (oldLabel) {
      const normalizedOld = normalizeEmotionEnum(oldLabel);
      if (normalizedOld && normalizedOld !== normalizedLabel) {
        pipeline.zrem(`post:emotion:${normalizedOld}:score`, postId);
      }
    }

    // ------------------------------
    // 🔥 META (lightweight)
    // ------------------------------
    pipeline.hset(`post:meta:${postId}`, {
      emotionLabel: normalizedLabel || "",
      emotionConfidence: (confidence ?? 1.0).toString(),
    });

    // ------------------------------
    // 🔥 FULL RANK DATA (QUAN TRỌNG)
    // ------------------------------
    pipeline.hset(`post:rank:${postId}`, {
      scores: JSON.stringify(scores || {}),
      confidence: (confidence ?? 1.0).toString(),
      primaryEmotion: primaryEmotion || "",
      secondaryEmotions: JSON.stringify(secondaryEmotions || []),
      isSarcasmOrConflict: isSarcasmOrConflict ? "1" : "0",
      mentalHealthRiskLevel: mentalHealthRiskLevel || "none",
      authorId: userId,
    });

    pipeline.expire(`post:rank:${postId}`, 30 * 24 * 60 * 60);

    // ------------------------------
    // 🔥 emotion index (optional filter)
    // ------------------------------
    const score = await this.redis.zscore("post:score", postId);
    if (score) {
      pipeline.zadd(
        `post:emotion:${normalizedLabel}:score`,
        Number(score),
        postId,
      );

      pipeline.expire(
        `post:emotion:${normalizedLabel}:score`,
        30 * 24 * 60 * 60,
      );
    }
    await pipeline.exec();
  }
}
