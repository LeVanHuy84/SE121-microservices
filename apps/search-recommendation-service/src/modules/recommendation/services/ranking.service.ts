import { Injectable, Logger } from '@nestjs/common';
import { RecommendationStateRepository } from './recommendation-state.repository';
import { EmbeddingService } from './embedding.service';

@Injectable()
export class RankingService {
  private readonly logger = new Logger(RankingService.name);
  private readonly modelWeight: number;
  private readonly retrievalWeight: number;
  private readonly graphWeight: number;
  private readonly emotionWeight: number;
  private readonly emotionScoringEnabled: boolean;
  private readonly rerankTopK: number;
  private readonly rerankTopKCpu: number;
  private readonly scoreFloor: number;
  private readonly scoreCeiling: number;
  private readonly mutualFriendCap: number;
  private readonly maxCandidates: number;
  private readonly emotionMaxAgeHours: number;

  constructor(
    private readonly repository: RecommendationStateRepository,
    private readonly embeddingService: EmbeddingService,
  ) {
    this.modelWeight =
      Number(process.env.RECOMMENDATION_QUERY_MODEL_WEIGHT) || 0.56;
    this.retrievalWeight =
      Number(process.env.RECOMMENDATION_QUERY_RETRIEVAL_WEIGHT) || 0.24;
    this.graphWeight =
      Number(process.env.RECOMMENDATION_QUERY_GRAPH_WEIGHT) || 0.12;
    this.emotionWeight =
      Number(process.env.RECOMMENDATION_QUERY_EMOTION_WEIGHT) || 0.08;
    this.emotionScoringEnabled =
      process.env.RECOMMENDATION_EMOTION_SCORING_ENABLED !== 'false';
    this.rerankTopK =
      Number(process.env.RECOMMENDATION_QUERY_RERANK_TOP_K) || 10;
    this.rerankTopKCpu =
      Number(process.env.RECOMMENDATION_QUERY_RERANK_TOP_K_CPU) || 4;
    this.scoreFloor = Number(process.env.RECOMMENDATION_SCORE_FLOOR) || 0.55;
    this.scoreCeiling = Number(process.env.RECOMMENDATION_SCORE_CEILING) || 0.9;
    this.mutualFriendCap =
      Number(process.env.RECOMMENDATION_MUTUAL_FRIEND_CAP) || 10;
    this.maxCandidates =
      Number(process.env.RECOMMENDATION_MAX_CANDIDATES) || 30;
    this.emotionMaxAgeHours =
      Number(process.env.RECOMMENDATION_EMOTION_DATA_MAX_AGE_HOURS) || 168;
  }

  async rankCandidates(
    viewerId: string,
    viewerProfileText: string | null,
    candidates: any[],
    viewerQueryEmbedding?: number[] | null,
  ): Promise<any[]> {
    if (candidates.length === 0) return [];

    const deduped = this.dedupeCandidates(candidates);
    if (deduped.length === 0) return [];

    const topK = this.resolveRerankTopK();
    const enrichK = Math.max(topK, 25);

    // Sort by retrieval score descending before selecting top_k
    deduped.sort((a, b) => {
      const diff =
        Number(b.retrievalScore || 0) - Number(a.retrievalScore || 0);
      if (diff !== 0) return diff;
      return String(a.candidateId).localeCompare(String(b.candidateId));
    });

    const enrichCandidates = deduped.slice(0, enrichK);
    const enrichIds = enrichCandidates.map((c) => String(c.candidateId));

    // Hydrate graph pair features and emotion profiles in parallel to halve DB round-trips.
    const [pairFeatures, emotionProfiles] = await Promise.all([
      this.repository.getGraphPairFeatures(viewerId, enrichIds),
      this.emotionScoringEnabled
        ? this.repository.getEmotionProfiles([viewerId, ...enrichIds])
        : Promise.resolve({} as Record<string, any>),
    ]);

    const viewerEmotion = emotionProfiles[viewerId];

    const rerankInput = enrichCandidates.slice(0, topK);
    const modelScores = await this.resolveModelScores(
      viewerProfileText,
      rerankInput,
      viewerQueryEmbedding,
    );

    const scored: any[] = [];
    for (const candidate of deduped) {
      const candidateId = String(candidate.candidateId);
      const pairFeature = pairFeatures[candidateId];

      const modelScore = Number(modelScores[candidateId] || 0.0);
      const retrievalScore = Number(candidate.retrievalScore || 0.0);
      const graphScore = pairFeature
        ? this.calculateGraphScore(pairFeature)
        : 0.0;
      const emotionDetails =
        viewerEmotion && emotionProfiles[candidateId]
          ? this.calculateEmotionDetails(
              viewerEmotion,
              emotionProfiles[candidateId],
            )
          : { score: 0.0, mode: 'none' as const };
      const emotionScore = emotionDetails.score;

      scored.push({
        ...candidate,
        modelScore,
        emotionScore,
        mutualFriendCount: pairFeature ? pairFeature.mutualFriendCount : 0,
        commonGroupCount: pairFeature
          ? Number(pairFeature.commonGroupCount || 0)
          : 0,
        finalScore: this.resolveFinalScore(
          retrievalScore,
          modelScore,
          graphScore,
          emotionScore,
        ),
        reasonCodes: this.buildReasonCodes(
          modelScore,
          pairFeature,
          emotionScore,
          emotionDetails.mode,
        ),
      });
    }

    scored.sort((a, b) => {
      const diffFinal = b.finalScore - a.finalScore;
      if (diffFinal !== 0) return diffFinal;
      const diffModel = b.modelScore - a.modelScore;
      if (diffModel !== 0) return diffModel;
      const diffRetrieval = b.retrievalScore - a.retrievalScore;
      if (diffRetrieval !== 0) return diffRetrieval;
      return String(a.candidateId).localeCompare(String(b.candidateId));
    });

    return scored.map((c, index) => ({
      ...c,
      rank: index + 1,
    }));
  }

  private dedupeCandidates(candidates: any[]): any[] {
    const deduped: any[] = [];
    const seen = new Set<string>();
    for (const c of candidates) {
      const id = String(c.candidateId || '').trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      deduped.push(c);
    }
    return deduped;
  }

  private calibrateSimilarity(similarity: number): number {
    let calibrated = similarity;
    if (this.scoreCeiling > this.scoreFloor) {
      calibrated =
        (similarity - this.scoreFloor) / (this.scoreCeiling - this.scoreFloor);
    } else {
      calibrated = (similarity + 1.0) / 2.0;
    }
    return Math.max(0.0, Math.min(1.0, calibrated));
  }

  private async resolveModelScores(
    viewerProfileText: string | null,
    candidates: any[],
    viewerQueryEmbedding?: number[] | null,
  ): Promise<Record<string, number>> {
    if (candidates.length === 0) {
      return {};
    }

    const start = Date.now();
    let dynamicGenCount = 0;
    let pgvectorScoreCount = 0;
    const scores: Record<string, number> = {};
    const allowSyncEmbedding =
      process.env.ALLOW_SYNC_QUERY_EMBEDDING === 'true';

    try {
      let queryVector = viewerQueryEmbedding;
      for (const candidate of candidates.slice(0, this.maxCandidates)) {
        // Fast path: reuse asymmetric cosine similarity already computed by pgvector in SQL.
        if (typeof candidate.modelCosSim === 'number') {
          pgvectorScoreCount++;
          scores[candidate.candidateId] = this.calibrateSimilarity(
            candidate.modelCosSim,
          );
          continue;
        }

        if (!viewerProfileText || !this.embeddingService.isReady()) {
          scores[candidate.candidateId] = 0.0;
          continue;
        }

        const text = candidate.candidateProfileText;
        if (!text) {
          scores[candidate.candidateId] = 0.0;
          continue;
        }

        if (!queryVector || queryVector.length === 0) {
          if (!allowSyncEmbedding) {
            scores[candidate.candidateId] = 0.0;
            continue;
          }
          dynamicGenCount++;
          queryVector = await this.embeddingService.generateEmbedding(
            this.embeddingService.formatQueryText(viewerProfileText),
          );
        }

        let candidateVector = candidate.embedding;
        if (!candidateVector || candidateVector.length === 0) {
          if (!allowSyncEmbedding) {
            scores[candidate.candidateId] = 0.0;
            continue;
          }
          dynamicGenCount++;
          candidateVector = await this.embeddingService.generateEmbedding(
            this.embeddingService.formatCandidateText(text),
          );
        }

        // Dot product / Cosine Similarity (fallback when embeddings are provided in-memory)
        let similarity = 0;
        for (let i = 0; i < queryVector.length; i++) {
          similarity += queryVector[i] * candidateVector[i];
        }

        scores[candidate.candidateId] = this.calibrateSimilarity(similarity);
      }
    } catch (err: any) {
      this.logger.error(`Model rerank inference failed: ${err.message}`);
    }

    if (dynamicGenCount > 0 || Date.now() - start >= 50) {
      this.logger.log(
        `resolveModelScores took ${Date.now() - start}ms (pgvector=${pgvectorScoreCount}, syncGen=${dynamicGenCount}/${candidates.length})`,
      );
    }
    return scores;
  }

  private calculateGraphScore(pairFeature: any): number {
    const cap = Math.max(1, this.mutualFriendCap);
    const mutualFriendScore =
      Math.min(pairFeature.mutualFriendCount, cap) / cap;
    const commonGroupScore =
      Math.min(Number(pairFeature.commonGroupCount || 0), 5) / 5;

    let recentEventScore = 0.0;
    const lastEventType = pairFeature.lastEventType || '';
    if (
      lastEventType === 'recommendation.graph.user-unblocked' ||
      lastEventType === 'recommendation.graph.friend-request-canceled'
    ) {
      recentEventScore = 0.1;
    }

    return Math.max(
      0.0,
      Math.min(
        1.0,
        0.65 * mutualFriendScore + 0.25 * commonGroupScore + recentEventScore,
      ),
    );
  }

  private calculateEmotionAffinity(viewer: any, candidate: any): number {
    return this.calculateEmotionDetails(viewer, candidate).score;
  }

  private calculateEmotionDetails(
    viewer: any,
    candidate: any,
  ): { score: number; mode: 'none' | 'homophily' | 'supportive' } {
    if (this.isEmotionStale(viewer) || this.isEmotionStale(candidate)) {
      return { score: 0.0, mode: 'none' };
    }

    const viewerNeg = Math.max(
      0,
      Math.min(1, Number(viewer.recentNegativityScore) || 0),
    );
    const candNeg = Math.max(
      0,
      Math.min(1, Number(candidate.recentNegativityScore) || 0),
    );
    const viewerRisk = Math.max(0, Math.min(1, Number(viewer.riskScore) || 0));
    const candRisk = Math.max(0, Math.min(1, Number(candidate.riskScore) || 0));

    const nowMs = Date.now();
    const viewerAgeHours = Math.max(
      0,
      (nowMs - new Date(viewer.updatedAt).getTime()) / (3600 * 1000),
    );
    const candAgeHours = Math.max(
      0,
      (nowMs - new Date(candidate.updatedAt).getTime()) / (3600 * 1000),
    );
    const freshness = Math.exp(-Math.max(viewerAgeHours, candAgeHours) / 72);

    const vectorSim = this.cosineSimilarity7D(
      viewer.emotionScores ?? viewer.emotionScoresJson,
      candidate.emotionScores ?? candidate.emotionScoresJson,
    );
    const similarity =
      vectorSim !== null ? vectorSim : 1.0 - Math.abs(viewerNeg - candNeg);

    const supportScore = 0.6 * (1.0 - candNeg) + 0.4 * (1.0 - candRisk);
    const viewerDistress = Math.max(
      0,
      Math.min(1, 0.5 * viewerNeg + 0.5 * viewerRisk),
    );

    if (viewerDistress < 0.45) {
      const score = Math.max(
        0.0,
        Math.min(1.0, (0.65 * similarity + 0.35 * supportScore) * freshness),
      );
      return {
        score,
        mode: similarity >= 0.65 && score > 0 ? 'homophily' : 'none',
      };
    }

    const coRuminationPenalty =
      Math.max(0, (viewerNeg + candNeg) / 2 - 0.5) * 0.6 +
      Math.max(0, (viewerRisk + candRisk) / 2 - 0.5) * 0.6;

    const score = Math.max(
      0.0,
      Math.min(
        1.0,
        (0.75 * supportScore + 0.25 * similarity - coRuminationPenalty) *
          freshness,
      ),
    );

    return {
      score,
      mode: supportScore >= 0.7 && score > 0.3 ? 'supportive' : 'none',
    };
  }

  private cosineSimilarity7D(
    rawA?: Record<string, number> | null,
    rawB?: Record<string, number> | null,
  ): number | null {
    if (!rawA || !rawB) return null;
    const emotions = [
      'joy',
      'sadness',
      'anger',
      'fear',
      'disgust',
      'surprise',
      'neutral',
    ];
    const normMap = (src: Record<string, number>) => {
      const out: Record<string, number> = {};
      for (const [k, v] of Object.entries(src)) {
        const num = Number(v);
        if (Number.isFinite(num) && num > 0) {
          out[k.toLowerCase()] = num;
        }
      }
      return out;
    };

    const a = normMap(rawA);
    const b = normMap(rawB);
    let dot = 0;
    let magA = 0;
    let magB = 0;
    for (const e of emotions) {
      const va = a[e] || 0;
      const vb = b[e] || 0;
      dot += va * vb;
      magA += va * va;
      magB += vb * vb;
    }

    if (magA <= 0 || magB <= 0) return null;
    return Math.max(0, Math.min(1, dot / (Math.sqrt(magA) * Math.sqrt(magB))));
  }

  private isEmotionStale(profile: any): boolean {
    if (!profile || !profile.updatedAt) return true;
    const ageMs = Date.now() - new Date(profile.updatedAt).getTime();
    return ageMs > this.emotionMaxAgeHours * 3600 * 1000;
  }

  private resolveFinalScore(
    retrievalScore: number,
    modelScore: number,
    graphScore: number,
    emotionScore: number,
  ): number {
    const raw =
      this.modelWeight * modelScore +
      this.retrievalWeight * retrievalScore +
      this.graphWeight * graphScore +
      this.emotionWeight * emotionScore;
    return Math.round(raw * 1000000) / 1000000;
  }

  private buildReasonCodes(
    modelScore: number,
    pairFeature: any,
    emotionScore: number,
    emotionMode: 'none' | 'homophily' | 'supportive' = 'none',
  ): string[] {
    const reasons = ['semantic_retrieval'];
    if (modelScore > 0) {
      reasons.push('semantic_rerank');
    }
    if (emotionMode === 'supportive') {
      reasons.push('emotion_supportive_match');
    } else if (emotionScore > 0) {
      reasons.push('emotion_affinity');
    }

    if (pairFeature) {
      if (pairFeature.mutualFriendCount > 0) {
        reasons.push('graph_mutual_friend');
      }
      if (Number(pairFeature.commonGroupCount || 0) > 0) {
        reasons.push('graph_common_group');
      }
      if (this.calculateGraphScore(pairFeature) > 0) {
        reasons.push('graph_rerank');
      }
      const lastEventType = pairFeature.lastEventType || '';
      if (lastEventType === 'recommendation.graph.user-unblocked') {
        reasons.push('graph_recent_unblock');
      } else if (
        lastEventType === 'recommendation.graph.friend-request-canceled'
      ) {
        reasons.push('graph_recent_request_canceled');
      } else if (lastEventType === 'recommendation.graph.friendship-removed') {
        reasons.push('graph_recent_friendship_removed');
      }
    }

    return reasons;
  }

  private resolveRerankTopK(): number {
    // We default to the CPU top K logic to ensure stability in non-GPU environments
    return Math.max(0, Math.min(this.rerankTopK, this.rerankTopKCpu));
  }
}
