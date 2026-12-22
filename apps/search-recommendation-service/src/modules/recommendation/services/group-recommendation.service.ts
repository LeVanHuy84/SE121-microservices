import { InjectRedis } from '@nestjs-modules/ioredis';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as crypto from 'crypto';
import Redis from 'ioredis';
import { Repository } from 'typeorm';
import { GroupEmbedding } from '../entities/group-embedding.entity';
import { EMBEDDING_VECTOR_DIMENSIONS } from '../entities/profile-embedding.entity';
import { EmbeddingService } from './embedding.service';
import { RecommendationStateRepository } from './recommendation-state.repository';

export interface GroupRecommendationQueryInput {
  viewerId: string;
  limit?: number;
  excludedGroupIds?: string[];
  friendGroupCounts?: Record<string, number>;
}

export interface GroupRecommendationCandidate {
  groupId: string;
  finalScore: number;
  semanticScore: number;
  socialScore: number;
  emotionScore: number;
  friendMemberCount: number;
  reasonCodes: string[];
}

const SUPPORTIVE_PRIMARY_CATEGORIES = new Set([
  'MENTAL_SUPPORT',
  'MINDFULNESS',
]);
const SUPPORTIVE_SECONDARY_CATEGORIES = new Set([
  'MUSIC',
  'BOOKS_WRITING',
  'ART_CREATIVE',
  'VOLUNTEER',
  'SPORTS_HEALTH',
]);
const SUPPORTIVE_KEYWORDS = [
  'chữa lành',
  'tâm lý',
  'chia sẻ',
  'thiền',
  'thư giãn',
  'lắng nghe',
  'đồng cảm',
  'tinh thần',
  'cảm xúc',
  'an yên',
  'mindfulness',
  'mental',
  'support',
  'healing',
  'relax',
  'calm',
  'chill',
  'acoustic',
  'lofi',
];

const GROUP_REC_CACHE_VERSION_KEY = 'rec:groups:version';
const GROUP_REC_CACHE_TTL_SECONDS = 600; // 10 minutes

@Injectable()
export class GroupRecommendationService {
  private readonly logger = new Logger(GroupRecommendationService.name);
  private readonly modelName = 'Xenova/multilingual-e5-base';
  private readonly emotionMaxAgeHours =
    Number(process.env.RECOMMENDATION_EMOTION_DATA_MAX_AGE_HOURS) || 168;

  constructor(
    @InjectRepository(GroupEmbedding)
    private readonly groupEmbeddingRepo: Repository<GroupEmbedding>,
    private readonly embeddingService: EmbeddingService,
    private readonly stateRepository: RecommendationStateRepository,
    @Optional()
    @InjectRedis()
    private readonly redis?: Redis,
  ) {}

  buildSemanticGroupText(input: {
    name: string;
    description?: string | null;
    category?: string | null;
    tags?: string[] | null;
  }): string {
    const tags = Array.isArray(input.tags)
      ? input.tags.filter((t) => typeof t === 'string' && t.trim().length > 0)
      : [];
    const segments = [
      input.name?.trim() ? `group: ${input.name.trim()}` : '',
      input.category?.trim() ? `category: ${input.category.trim()}` : '',
      tags.length > 0 ? `tags: ${tags.join(', ')}` : '',
      input.description?.trim()
        ? `description: ${input.description.trim()}`
        : '',
    ].filter(Boolean);
    return segments.join('\n');
  }

  async upsertGroupEmbedding(input: {
    groupId: string;
    name: string;
    description?: string | null;
    category?: string | null;
    tags?: string[] | null;
    privacy?: string | null;
    members?: number;
  }): Promise<void> {
    const groupId = String(input.groupId || '').trim();
    if (!groupId) return;

    const tags = Array.isArray(input.tags) ? input.tags : [];
    const category = input.category || 'OTHER';
    const privacy = input.privacy || 'PUBLIC';
    const members = Math.max(0, Number(input.members) || 1);
    const semanticGroupText = this.buildSemanticGroupText({
      name: input.name,
      description: input.description,
      category,
      tags,
    });

    let embedding: number[] = [];
    if (semanticGroupText && this.embeddingService.isReady()) {
      try {
        embedding = await this.embeddingService.generateEmbedding(
          this.embeddingService.formatCandidateText(semanticGroupText),
        );
      } catch (err: any) {
        this.logger.warn(
          `Failed to generate group embedding for ${groupId}: ${err.message}`,
        );
      }
    }

    const hasValidEmbeddingVector =
      embedding.length === EMBEDDING_VECTOR_DIMENSIONS;
    if (embedding.length > 0 && !hasValidEmbeddingVector) {
      this.logger.warn(
        `Skipping group embedding_vector write for ${groupId}: expected ${EMBEDDING_VECTOR_DIMENSIONS} dims, got ${embedding.length}.`,
      );
    }

    const entity = this.groupEmbeddingRepo.create({
      groupId,
      name: input.name,
      category,
      tags,
      privacy,
      members,
      semanticGroupText,
      embeddingJson: embedding,
      embeddingVector: hasValidEmbeddingVector ? embedding : null,
      dimensions: embedding.length,
      modelName: this.modelName,
      updatedAt: new Date(),
    });
    await this.groupEmbeddingRepo.save(entity);
    await this.invalidateGroupCache();
  }

  async updateGroupMetadata(input: {
    groupId: string;
    name?: string;
    description?: string;
    category?: string;
    tags?: string[];
    privacy?: string;
    members?: number;
  }): Promise<void> {
    const groupId = String(input.groupId || '').trim();
    if (!groupId) return;

    const existing = await this.groupEmbeddingRepo.findOneBy({ groupId });
    if (!existing) {
      if (input.name) {
        await this.upsertGroupEmbedding({
          groupId,
          name: input.name,
          description: input.description,
          category: input.category,
          tags: input.tags,
          privacy: input.privacy,
          members: input.members,
        });
      }
      return;
    }

    const textChanged =
      input.name !== undefined ||
      input.description !== undefined ||
      input.category !== undefined ||
      input.tags !== undefined;

    if (textChanged) {
      await this.upsertGroupEmbedding({
        groupId,
        name: input.name ?? existing.name,
        description:
          input.description !== undefined
            ? input.description
            : this.extractDescriptionFromText(existing.semanticGroupText),
        category: input.category ?? existing.category,
        tags: input.tags ?? existing.tags,
        privacy: input.privacy ?? existing.privacy,
        members: input.members ?? existing.members,
      });
      return;
    }

    await this.groupEmbeddingRepo.update(
      { groupId },
      {
        ...(input.privacy !== undefined ? { privacy: input.privacy } : {}),
        ...(input.members !== undefined ? { members: input.members } : {}),
        updatedAt: new Date(),
      },
    );
    await this.invalidateGroupCache();
  }

  async deleteGroupEmbedding(groupId: string): Promise<void> {
    if (!groupId) return;
    await this.groupEmbeddingRepo.delete({ groupId });
    await this.invalidateGroupCache();
  }

  async queryGroupRecommendations(
    input: GroupRecommendationQueryInput,
  ): Promise<{
    viewerId: string;
    distress: number;
    candidates: GroupRecommendationCandidate[];
  }> {
    const viewerId = String(input.viewerId || '').trim();
    const limit = Math.max(1, Math.min(50, Number(input.limit) || 10));
    const excludedSet = new Set(
      (input.excludedGroupIds || []).map((id) => String(id).trim()),
    );
    const friendGroupCounts = input.friendGroupCounts || {};

    if (!viewerId) {
      return { viewerId, distress: 0, candidates: [] };
    }

    const startedAt = Date.now();
    const cacheKey = await this.buildGroupRecCacheKey(
      viewerId,
      limit,
      excludedSet,
      friendGroupCounts,
    );
    const cached = await this.getCached<{
      viewerId: string;
      distress: number;
      candidates: GroupRecommendationCandidate[];
    }>(cacheKey);
    if (cached) {
      return cached;
    }

    const [viewerProfile, emotionProfiles] = await Promise.all([
      this.stateRepository.getProfileEmbedding(viewerId),
      this.stateRepository.getEmotionProfiles([viewerId]),
    ]);

    const viewerEmotion = emotionProfiles[viewerId];
    const viewerDistress = this.computeViewerDistress(viewerEmotion);
    const queryEmbedding: number[] = viewerProfile?.queryEmbedding || [];

    const candidatePoolLimit = Math.max(40, limit * 4);
    const rows = await this.fetchCandidateGroups(
      queryEmbedding,
      excludedSet,
      Object.keys(friendGroupCounts),
      candidatePoolLimit,
    );

    const scored: GroupRecommendationCandidate[] = rows
      .filter((row) => !excludedSet.has(String(row.groupId)))
      .map((row) => {
        const groupId = String(row.groupId);
        const semanticScore = Math.max(
          0,
          Math.min(1, Number(row.retrievalScore) || 0),
        );
        const friendMemberCount = Math.max(
          0,
          Number(friendGroupCounts[groupId]) || 0,
        );
        const memberCount = Math.max(1, Number(row.members) || 1);
        const friendSignal = Math.min(friendMemberCount, 5) / 5;
        const popularitySignal = Math.min(1, Math.log1p(memberCount) / 6);
        const socialScore = 0.7 * friendSignal + 0.3 * popularitySignal;

        const emotionScore = this.computeGroupEmotionScore(
          row.category,
          row.tags,
          row.semanticGroupText,
          viewerDistress,
        );

        const finalScore =
          viewerDistress >= 0.45
            ? 0.35 * semanticScore + 0.25 * socialScore + 0.4 * emotionScore
            : 0.6 * semanticScore + 0.3 * socialScore + 0.1 * emotionScore;

        const reasonCodes: string[] = [];
        if (semanticScore >= 0.55) {
          reasonCodes.push('semantic_interest_match');
        }
        if (friendMemberCount > 0) {
          reasonCodes.push('friend_in_group');
        }
        if (viewerDistress >= 0.45 && emotionScore >= 0.6) {
          reasonCodes.push('emotion_supportive_group');
        } else if (memberCount >= 10) {
          reasonCodes.push('popular_group');
        }

        return {
          groupId,
          finalScore: Math.round(finalScore * 1_000_000) / 1_000_000,
          semanticScore: Math.round(semanticScore * 1_000_000) / 1_000_000,
          socialScore: Math.round(socialScore * 1_000_000) / 1_000_000,
          emotionScore: Math.round(emotionScore * 1_000_000) / 1_000_000,
          friendMemberCount,
          reasonCodes,
        };
      });

    scored.sort((a, b) => {
      if (b.finalScore !== a.finalScore) return b.finalScore - a.finalScore;
      if (b.friendMemberCount !== a.friendMemberCount) {
        return b.friendMemberCount - a.friendMemberCount;
      }
      return a.groupId.localeCompare(b.groupId);
    });

    const result = {
      viewerId,
      distress: viewerDistress,
      candidates: scored.slice(0, limit),
    };
    const totalMs = Date.now() - startedAt;
    if (totalMs >= 200) {
      this.logger.warn(
        `Slow queryGroupRecommendations viewer=${viewerId} totalMs=${totalMs} rows=${rows.length} returned=${result.candidates.length}`,
      );
    }
    await this.setCached(cacheKey, result);
    return result;
  }

  private async invalidateGroupCache(): Promise<void> {
    if (!this.redis) return;
    try {
      await this.redis.incr(GROUP_REC_CACHE_VERSION_KEY);
    } catch (err: any) {
      this.logger.warn(
        `Failed to invalidate group recommendation cache: ${err.message}`,
      );
    }
  }

  private async buildGroupRecCacheKey(
    viewerId: string,
    limit: number,
    excludedSet: Set<string>,
    friendGroupCounts: Record<string, number>,
  ): Promise<string> {
    let version = '0';
    if (this.redis) {
      try {
        version = (await this.redis.get(GROUP_REC_CACHE_VERSION_KEY)) || '0';
      } catch {
        version = '0';
      }
    }
    const payload = JSON.stringify({
      excluded: [...excludedSet].sort(),
      friends: Object.entries(friendGroupCounts).sort(([a], [b]) =>
        a.localeCompare(b),
      ),
    });
    const hash = crypto
      .createHash('sha256')
      .update(payload)
      .digest('hex')
      .slice(0, 16);
    return `rec:groups:v${version}:${viewerId}:${limit}:${hash}`;
  }

  private async getCached<T>(key: string): Promise<T | null> {
    if (!this.redis) return null;
    try {
      const raw = await this.redis.get(key);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  }

  private async setCached<T>(key: string, value: T): Promise<void> {
    if (!this.redis) return;
    try {
      await this.redis.setex(
        key,
        GROUP_REC_CACHE_TTL_SECONDS,
        JSON.stringify(value),
      );
    } catch {
      // Non-blocking cache write
    }
  }

  private async fetchCandidateGroups(
    queryEmbedding: number[],
    excludedSet: Set<string>,
    friendGroupIds: string[],
    limit: number,
  ): Promise<
    Array<{
      groupId: string;
      name: string;
      category: string;
      tags: string[];
      members: number;
      semanticGroupText: string | null;
      retrievalScore: number;
    }>
  > {
    const excludedArr = [...excludedSet];
    const hasQueryEmbedding = queryEmbedding.length > 0;

    let semanticRows: any[] = [];
    if (hasQueryEmbedding) {
      const vectorLiteral = `[${queryEmbedding.join(',')}]`;
      try {
        semanticRows = await this.groupEmbeddingRepo.query(
          `SELECT
             ge.group_id AS "groupId",
             ge.name AS "name",
             ge.category AS "category",
             ge.tags_json AS "tags",
             ge.members AS "members",
             ge.semantic_group_text AS "semanticGroupText",
             1 - (ge.embedding_vector <=> $1::vector) AS "retrievalScore"
           FROM group_embeddings ge
           WHERE ge.privacy = 'PUBLIC'
             AND ge.embedding_vector IS NOT NULL
             AND ge.dimensions = $2
             AND (CARDINALITY($3::varchar[]) = 0 OR NOT (ge.group_id = ANY($3::varchar[])))
           ORDER BY ge.embedding_vector <=> $1::vector ASC
           LIMIT $4`,
          [vectorLiteral, queryEmbedding.length, excludedArr, limit],
        );
      } catch (err: any) {
        this.logger.warn(
          `pgvector group search failed, falling back to metadata query: ${err.message}`,
        );
      }
    }

    if (semanticRows.length === 0) {
      semanticRows = await this.groupEmbeddingRepo.query(
        `SELECT
           ge.group_id AS "groupId",
           ge.name AS "name",
           ge.category AS "category",
           ge.tags_json AS "tags",
           ge.members AS "members",
           ge.semantic_group_text AS "semanticGroupText",
           0.0 AS "retrievalScore"
         FROM group_embeddings ge
         WHERE ge.privacy = 'PUBLIC'
           AND (CARDINALITY($1::varchar[]) = 0 OR NOT (ge.group_id = ANY($1::varchar[])))
         ORDER BY ge.members DESC, ge.updated_at DESC
         LIMIT $2`,
        [excludedArr, limit],
      );
    }

    // Ensure friend-joined public groups are also included in the pool
    const seenIds = new Set(semanticRows.map((r) => String(r.groupId)));
    const missingFriendGroupIds = friendGroupIds.filter(
      (id) => !seenIds.has(id) && !excludedSet.has(id),
    );
    if (missingFriendGroupIds.length > 0) {
      const friendRows = await this.groupEmbeddingRepo.query(
        `SELECT
           ge.group_id AS "groupId",
           ge.name AS "name",
           ge.category AS "category",
           ge.tags_json AS "tags",
           ge.members AS "members",
           ge.semantic_group_text AS "semanticGroupText",
           0.0 AS "retrievalScore"
         FROM group_embeddings ge
         WHERE ge.privacy = 'PUBLIC'
           AND ge.group_id = ANY($1::varchar[])`,
        [missingFriendGroupIds],
      );
      semanticRows.push(...friendRows);
    }

    return semanticRows;
  }

  private computeViewerDistress(viewerEmotion: any): number {
    if (!viewerEmotion || !viewerEmotion.updatedAt) return 0;
    const ageMs = Date.now() - new Date(viewerEmotion.updatedAt).getTime();
    if (ageMs > this.emotionMaxAgeHours * 3600 * 1000) return 0;

    const neg = Math.max(
      0,
      Math.min(1, Number(viewerEmotion.recentNegativityScore) || 0),
    );
    const risk = Math.max(0, Math.min(1, Number(viewerEmotion.riskScore) || 0));
    return Math.max(0, Math.min(1, 0.5 * neg + 0.5 * risk));
  }

  private computeGroupEmotionScore(
    category: string,
    tags: string[],
    semanticGroupText: string | null,
    viewerDistress: number,
  ): number {
    const normalizedCat = String(category || 'OTHER').toUpperCase();
    const haystack = [
      normalizedCat,
      ...(Array.isArray(tags) ? tags : []),
      semanticGroupText || '',
    ]
      .join(' ')
      .toLowerCase();

    let supportiveStrength = 0.2;
    if (SUPPORTIVE_PRIMARY_CATEGORIES.has(normalizedCat)) {
      supportiveStrength = 1.0;
    } else if (SUPPORTIVE_SECONDARY_CATEGORIES.has(normalizedCat)) {
      supportiveStrength = 0.7;
    } else if (SUPPORTIVE_KEYWORDS.some((kw) => haystack.includes(kw))) {
      supportiveStrength = 0.65;
    }

    if (viewerDistress >= 0.45) {
      return supportiveStrength;
    }

    // Normal state: slight preference for healthy/engaging communities without over-biasing
    return 0.4 + 0.3 * supportiveStrength;
  }

  private extractDescriptionFromText(text: string | null): string | null {
    if (!text) return null;
    const match = text.match(/description:\s*([\s\S]*)$/i);
    return match ? match[1].trim() : null;
  }
}
