import { Inject, Injectable, Logger } from "@nestjs/common";
import { InjectRedis } from "@nestjs-modules/ioredis";
import Redis from "ioredis";
import { ClientProxy } from "@nestjs/microservices";
import { firstValueFrom } from "rxjs";
import { EmotionRankingFeaturesDto } from "@repo/dtos";
import { PersonalFeedHelper } from "../../feed-pipeline/helpers/personal-feed.helper";

const CACHE_TTL_SECONDS = 900; // 15 min

@Injectable()
export class EmotionFeatureService {
  private readonly logger = new Logger(EmotionFeatureService.name);

  constructor(
    @InjectRedis() private readonly redis: Redis,
    @Inject("EMOTION_INTELLIGENCE_SERVICE")
    private readonly emotionIntelligenceClient: ClientProxy,
  ) {}

  // =========================
  // PUBLIC API
  // =========================

  async getEmotionFeatures(
    userId: string,
  ): Promise<EmotionRankingFeaturesDto | null> {
    try {
      const cached = await this.getCachedFeatures(userId);
      if (cached) return cached;

      const fetched = await this.fetchFromAnalysisService(userId);
      if (!fetched) return null;

      const normalized = this.normalizeFeatures(fetched);

      await this.cacheFeatures(userId, normalized);
      return normalized;
    } catch (error) {
      this.logger.warn(
        `Failed to get emotion features for user ${userId}: ${
          (error as Error).message
        }`,
      );
      return null;
    }
  }

  async invalidateUserCache(userId: string): Promise<void> {
    await this.redis.del(this.getCacheKey(userId));
  }

  // =========================
  // RANKING CORE (GRADUAL MOOD REGULATION)
  // =========================

  calcDistress(features?: Partial<EmotionRankingFeaturesDto> | null): number {
    return PersonalFeedHelper.calcDistress(features);
  }

  calcEmotionScore(
    features: EmotionRankingFeaturesDto,
    post: {
      scores: Record<string, number>;
      confidence?: number;
      mentalHealthRiskLevel?: string;
    },
    precomputedDistress?: number,
  ): number {
    const moodRegulationScore = this.calcMoodRegulationScore(
      features,
      post.scores || {},
      precomputedDistress,
    );
    const riskPenalty = this.calcRiskPenalty(features, post.scores || {});
    const confidenceWeight = 0.7 + (post.confidence ?? 0) * 0.3;

    const finalScore =
      (moodRegulationScore - 0.25 * riskPenalty) * confidenceWeight;
    return this.clamp(finalScore);
  }

  calcMoodRegulationScore(
    features: EmotionRankingFeaturesDto,
    postScores: Record<string, number>,
    precomputedDistress?: number,
  ): number {
    const distress =
      precomputedDistress !== undefined
        ? precomputedDistress
        : this.calcDistress(features);

    // 1. Chế độ Bình thường (Distress <= 0.3): Ưu tiên tích cực, trung tính & giữ đa dạng cảm xúc
    if (distress <= 0.3) {
      const joy = postScores.joy || 0;
      const neutral = postScores.neutral || 0;
      const surprise = postScores.surprise || 0;
      const sadness = postScores.sadness || 0;
      return this.clamp(
        0.45 * joy + 0.35 * neutral + 0.15 * surprise + 0.05 * sadness,
      );
    }

    // 2. Chế độ Điều hòa cảm xúc tiệm tiến (Gradual Mood-Regulation, Distress > 0.3):
    // Cầu nối trung tính (0.60), nâng đỡ tích cực nhẹ (0.25) và đồng cảm nhẹ (0.15);
    // nội dung kích động anger/fear/disgust đã được xử lý ở Pha 2 và -lambda * Toxicity.
    const neutral = postScores.neutral || 0;
    const joy = postScores.joy || 0;
    const sadness = postScores.sadness || 0;
    return this.clamp(0.6 * neutral + 0.25 * joy + 0.15 * sadness);
  }

  // =========================
  // CACHE
  // =========================

  private getCacheKey(userId: string): string {
    return `cache:emotion:features:${userId}`;
  }

  private async getCachedFeatures(
    userId: string,
  ): Promise<EmotionRankingFeaturesDto | null> {
    const cached = await this.redis.get(this.getCacheKey(userId));
    if (!cached) return null;

    try {
      return this.normalizeFeatures(JSON.parse(cached));
    } catch {
      return null;
    }
  }

  private async cacheFeatures(
    userId: string,
    features: EmotionRankingFeaturesDto,
  ): Promise<void> {
    await this.redis.setex(
      this.getCacheKey(userId),
      CACHE_TTL_SECONDS,
      JSON.stringify(features),
    );
  }

  // =========================
  // FETCH
  // =========================

  private async fetchFromAnalysisService(
    userId: string,
  ): Promise<EmotionRankingFeaturesDto | null> {
    try {
      const response = await firstValueFrom(
        this.emotionIntelligenceClient.send("get_emotion_ranking_features", {
          userId,
        }),
      );

      this.logger.debug(
        `Received response from emotion intelligence service for user ${userId}: ${JSON.stringify(response)}`,
      );

      return response ?? null;
    } catch (error) {
      this.logger.warn(
        `TCP request failed for user ${userId}: ${(error as Error).message}`,
      );
      return null;
    }
  }

  // =========================
  // NORMALIZATION
  // =========================

  private normalizeFeatures(
    input: Partial<EmotionRankingFeaturesDto>,
  ): EmotionRankingFeaturesDto {
    return {
      userEmotionPreference: this.normalizeProbabilityMap(
        input.userEmotionPreference,
      ),
      last24hEmotionDistribution: this.normalizeNonNegativeMap(
        input.last24hEmotionDistribution,
      ),
      negativeRatio7d: this.clamp(input.negativeRatio7d ?? 0),
      emotionVolatility7d: this.clamp(input.emotionVolatility7d ?? 0),
      riskScore: this.clamp(input.riskScore ?? 0),
      recentNegativityScore: this.clamp(input.recentNegativityScore ?? 0),
      emotionMomentum: this.clampSigned(input.emotionMomentum ?? 0),
    };
  }

  private normalizeProbabilityMap(
    map?: Record<string, number>,
  ): Record<string, number> {
    if (!map) return {};

    const normalized: Record<string, number> = {};
    for (const [key, value] of Object.entries(map)) {
      const safeValue = Number.isFinite(value) ? Number(value) : 0;
      normalized[key] = this.clamp(safeValue);
    }
    return normalized;
  }

  private normalizeNonNegativeMap(
    map?: Record<string, number>,
  ): Record<string, number> {
    if (!map) return {};

    const normalized: Record<string, number> = {};
    for (const [key, value] of Object.entries(map)) {
      const safeValue = Number.isFinite(value) ? Number(value) : 0;
      normalized[key] = Math.max(0, safeValue);
    }
    return normalized;
  }

  private clamp(value: number): number {
    return Math.max(0, Math.min(1, value));
  }

  private clampSigned(value: number): number {
    return Math.max(-1, Math.min(1, value));
  }

  // =========================
  // AUXILIARY SCORING
  // =========================

  private calcRiskPenalty(
    features: EmotionRankingFeaturesDto,
    postScores: Record<string, number>,
  ): number {
    const distress = this.calcDistress(features);

    const negative =
      (postScores.sadness || 0) * 0.4 +
      (postScores.anger || 0) * 0.3 +
      (postScores.fear || 0) * 0.3;

    return this.clamp(distress * Math.pow(negative, 2));
  }
}
