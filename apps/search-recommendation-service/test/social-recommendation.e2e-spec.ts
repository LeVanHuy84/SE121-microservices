import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RedisModule, getRedisConnectionToken } from '@nestjs-modules/ioredis';
import { DataSource } from 'typeorm';
import { Client as PgClient } from 'pg';
import Redis from 'ioredis';
import { GenericContainer, StartedTestContainer, Wait } from 'testcontainers';
import { RedisContainer, StartedRedisContainer } from '@testcontainers/redis';

import { RecommendationModule } from '../src/modules/recommendation/recommendation.module';
import { RecommendationStateRepository } from '../src/modules/recommendation/services/recommendation-state.repository';
import { QueryService } from '../src/modules/recommendation/services/query.service';
import { QueryCacheService } from '../src/modules/recommendation/services/query-cache.service';
import { GroupRecommendationService } from '../src/modules/recommendation/services/group-recommendation.service';

import { ProfileEmbedding } from '../src/modules/recommendation/entities/profile-embedding.entity';
import { RecommendationFriendship } from '../src/modules/recommendation/entities/recommendation-friendship.entity';
import { RecommendationPendingRequest } from '../src/modules/recommendation/entities/recommendation-pending-request.entity';
import { RecommendationBlock } from '../src/modules/recommendation/entities/recommendation-block.entity';
import { RecommendationDismissal } from '../src/modules/recommendation/entities/recommendation-dismissal.entity';
import { RecommendationGraphEventJournal } from '../src/modules/recommendation/entities/recommendation-graph-event-journal.entity';
import { RecommendationPairFeature } from '../src/modules/recommendation/entities/recommendation-pair-feature.entity';
import { RecommendationGlobalFallbackCandidate } from '../src/modules/recommendation/entities/recommendation-global-fallback-candidate.entity';
import { RecommendationEmotionProfile } from '../src/modules/recommendation/entities/recommendation-emotion-profile.entity';
import { GroupEmbedding } from '../src/modules/recommendation/entities/group-embedding.entity';

import { InitializeSearchRecommendationSchema1766119999999 } from '../src/migrations/1766119999999-InitializeSearchRecommendationSchema';
import { CreateGroupEmbeddingsAndIndexes1766120000000 } from '../src/migrations/1766120000000-CreateGroupEmbeddingsAndIndexes';
import { MigrateEmbeddingColumnsToVectorAndHnsw1766120001000 } from '../src/migrations/1766120001000-MigrateEmbeddingColumnsToVectorAndHnsw';

const VECTOR_DIMS = 768;

/**
 * Generates a deterministic L2-normalized 768-dim vector centered on a basis axis
 * with small pseudo-random jitter so cosine similarities behave predictably.
 */
function makeClusterVector(
  axis: number,
  seed: number,
  noise = 0.08,
  secondaryAxis?: { axis: number; weight: number },
): number[] {
  const vec = new Array<number>(VECTOR_DIMS).fill(0);
  // Deterministic LCG
  let state = (seed * 1664525 + 1013904223) >>> 0;
  const nextRand = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return (state / 0xffffffff) * 2 - 1;
  };

  for (let i = 0; i < VECTOR_DIMS; i++) {
    vec[i] = nextRand() * noise;
  }
  const baseIdx = (axis * 64) % VECTOR_DIMS;
  vec[baseIdx] = 1.0;
  vec[(baseIdx + 1) % VECTOR_DIMS] = 0.85;
  vec[(baseIdx + 2) % VECTOR_DIMS] = 0.65;

  if (secondaryAxis) {
    const secIdx = (secondaryAxis.axis * 64) % VECTOR_DIMS;
    vec[secIdx] += secondaryAxis.weight;
    vec[(secIdx + 1) % VECTOR_DIMS] += secondaryAxis.weight * 0.85;
    vec[(secIdx + 2) % VECTOR_DIMS] += secondaryAxis.weight * 0.65;
  }

  let normSq = 0;
  for (let i = 0; i < VECTOR_DIMS; i++) {
    normSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(normSq) || 1;
  return vec.map((v) => Number((v / norm).toFixed(6)));
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return Number(sorted[idx].toFixed(2));
}

describe('Social Recommendation (Friends & Groups) E2E — PostgreSQL pgvector + Redis', () => {
  let pgContainer: StartedTestContainer | undefined;
  let redisContainer: StartedRedisContainer | undefined;
  let app: INestApplication;
  let dataSource: DataSource;
  let redis: Redis;

  let stateRepository: RecommendationStateRepository;
  let queryService: QueryService;
  let queryCacheService: QueryCacheService;
  let groupRecommendationService: GroupRecommendationService;

  const prevEnv: Record<string, string | undefined> = {};

  jest.setTimeout(180000);

  beforeAll(async () => {
    prevEnv.MOCK_EXTERNAL_MODELS = process.env.MOCK_EXTERNAL_MODELS;
    prevEnv.RECOMMENDATION_QUERY_CACHE_TTL_SECONDS =
      process.env.RECOMMENDATION_QUERY_CACHE_TTL_SECONDS;
    prevEnv.RECOMMENDATION_QUERY_SESSION_TTL_SECONDS =
      process.env.RECOMMENDATION_QUERY_SESSION_TTL_SECONDS;
    prevEnv.RECOMMENDATION_QUERY_SESSION_WINDOW_SIZE =
      process.env.RECOMMENDATION_QUERY_SESSION_WINDOW_SIZE;
    prevEnv.RECOMMENDATION_EMOTION_DATA_MAX_AGE_HOURS =
      process.env.RECOMMENDATION_EMOTION_DATA_MAX_AGE_HOURS;

    // Mock only the HuggingFace model loader; keep PostgreSQL, pgvector HNSW and Redis 100% real.
    process.env.MOCK_EXTERNAL_MODELS = 'true';
    process.env.RECOMMENDATION_QUERY_CACHE_TTL_SECONDS = '300';
    process.env.RECOMMENDATION_QUERY_SESSION_TTL_SECONDS = '300';
    process.env.RECOMMENDATION_QUERY_SESSION_WINDOW_SIZE = '40';
    process.env.RECOMMENDATION_EMOTION_DATA_MAX_AGE_HOURS = '168';

    let pgHost: string;
    let pgPort: number;
    let pgUser: string;
    let pgPassword: string;
    let pgDatabase: string;
    let redisUrl: string;

    if (process.env.E2E_POSTGRES_URL) {
      const parsed = new URL(process.env.E2E_POSTGRES_URL);
      pgHost = parsed.hostname;
      pgPort = Number(parsed.port) || 5432;
      pgUser = decodeURIComponent(parsed.username || 'postgres');
      pgPassword = decodeURIComponent(parsed.password || 'postgres');
      pgDatabase = parsed.pathname.replace(/^\//, '') || 'postgres';
    } else {
      pgContainer = await new GenericContainer('pgvector/pgvector:pg17')
        .withEnvironment({
          POSTGRES_USER: 'postgres',
          POSTGRES_PASSWORD: 'postgres_e2e_password',
          POSTGRES_DB: 'recommendation_e2e',
        })
        .withExposedPorts(5432)
        .withWaitStrategy(
          Wait.forLogMessage(
            'database system is ready to accept connections',
            2,
          ),
        )
        .start();

      pgHost = pgContainer.getHost();
      pgPort = pgContainer.getMappedPort(5432);
      pgUser = 'postgres';
      pgPassword = 'postgres_e2e_password';
      pgDatabase = 'recommendation_e2e';
    }

    if (process.env.E2E_REDIS_URL) {
      redisUrl = process.env.E2E_REDIS_URL;
    } else {
      redisContainer = await new RedisContainer('redis:7-alpine').start();
      redisUrl = redisContainer.getConnectionUrl();
    }

    // Ensure extensions required by migrations exist on a fresh PostgreSQL instance
    const bootstrapClient = new PgClient({
      host: pgHost,
      port: pgPort,
      user: pgUser,
      password: pgPassword,
      database: pgDatabase,
    });
    await bootstrapClient.connect();
    await bootstrapClient.query('CREATE EXTENSION IF NOT EXISTS "uuid-ossp";');
    await bootstrapClient.query('CREATE EXTENSION IF NOT EXISTS vector;');
    await bootstrapClient.end();

    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [
        TypeOrmModule.forRoot({
          type: 'postgres',
          host: pgHost,
          port: pgPort,
          username: pgUser,
          password: pgPassword,
          database: pgDatabase,
          entities: [
            ProfileEmbedding,
            RecommendationFriendship,
            RecommendationPendingRequest,
            RecommendationBlock,
            RecommendationDismissal,
            RecommendationGraphEventJournal,
            RecommendationPairFeature,
            RecommendationGlobalFallbackCandidate,
            RecommendationEmotionProfile,
            GroupEmbedding,
          ],
          synchronize: false,
          migrations: [
            InitializeSearchRecommendationSchema1766119999999,
            CreateGroupEmbeddingsAndIndexes1766120000000,
            MigrateEmbeddingColumnsToVectorAndHnsw1766120001000,
          ],
          migrationsRun: true,
        }),
        RedisModule.forRoot({
          type: 'single',
          url: redisUrl,
        }),
        RecommendationModule,
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();

    dataSource = moduleRef.get(DataSource);
    redis = moduleRef.get<Redis>(getRedisConnectionToken());
    stateRepository = moduleRef.get(RecommendationStateRepository);
    queryService = moduleRef.get(QueryService);
    queryCacheService = moduleRef.get(QueryCacheService);
    groupRecommendationService = moduleRef.get(GroupRecommendationService);
  });

  afterAll(async () => {
    try {
      if (redis && redis.status !== 'end') {
        await redis.quit();
      }
    } catch {
      // ignore teardown errors
    }
    if (app) await app.close();
    if (pgContainer) await pgContainer.stop();
    if (redisContainer) await redisContainer.stop();

    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  beforeEach(async () => {
    await redis.flushdb();
    await dataSource.query(`
      TRUNCATE TABLE
        profile_embeddings,
        group_embeddings,
        recommendation_friendships,
        recommendation_pending_requests,
        recommendation_blocks,
        recommendation_dismissals,
        recommendation_pair_features,
        recommendation_emotion_profiles,
        recommendation_global_fallback_candidates
      RESTART IDENTITY CASCADE;
    `);
  });

  async function seedFriendScenario() {
    const nowIso = new Date().toISOString();

    // Viewer in cluster 0
    await stateRepository.upsertProfileEmbedding(
      'user-viewer',
      'Thích âm nhạc acoustic, chữa lành, đọc sách tâm lý',
      makeClusterVector(0, 1, 0.03),
      makeClusterVector(0, 2, 0.03),
      'Xenova/multilingual-e5-base',
      nowIso,
    );

    // Same-cluster semantic matches
    await stateRepository.upsertProfileEmbedding(
      'user-match-supportive',
      'Nghe nhạc lofi, thiền định và chia sẻ tích cực',
      makeClusterVector(0, 10, 0.05),
      makeClusterVector(0, 11, 0.05),
      'Xenova/multilingual-e5-base',
      nowIso,
    );
    await stateRepository.upsertProfileEmbedding(
      'user-match-rumination',
      'Thích âm nhạc trầm buồn, suy tư đêm khuya',
      makeClusterVector(0, 12, 0.05),
      makeClusterVector(0, 13, 0.05),
      'Xenova/multilingual-e5-base',
      nowIso,
    );
    await stateRepository.upsertProfileEmbedding(
      'user-match-stale-emotion',
      'Thích đọc sách, uống trà và đi bộ',
      makeClusterVector(0, 14, 0.05),
      makeClusterVector(0, 15, 0.05),
      'Xenova/multilingual-e5-base',
      nowIso,
    );

    // Excluded candidates (must be filtered by SQL NOT EXISTS anti-joins)
    const excludedUsers = [
      'user-friend',
      'user-pending',
      'user-blocked',
      'user-dismissed-active',
    ];
    for (let i = 0; i < excludedUsers.length; i++) {
      await stateRepository.upsertProfileEmbedding(
        excludedUsers[i],
        'Rất giống sở thích nhưng phải bị lọc',
        makeClusterVector(0, 30 + i, 0.01),
        makeClusterVector(0, 40 + i, 0.01),
        'Xenova/multilingual-e5-base',
        nowIso,
      );
    }

    // Expired dismissal MUST remain eligible
    await stateRepository.upsertProfileEmbedding(
      'user-dismissed-expired',
      'Từng bị bỏ qua nhưng đã hết hạn',
      makeClusterVector(0, 50, 0.04),
      makeClusterVector(0, 51, 0.04),
      'Xenova/multilingual-e5-base',
      nowIso,
    );

    // Distant cluster candidates (for ranking separation & pagination)
    for (let i = 0; i < 40; i++) {
      const axis = i < 15 ? 1 : 2 + (i % 5);
      await stateRepository.upsertProfileEmbedding(
        `user-pool-${String(i).padStart(2, '0')}`,
        `Người dùng nhóm sở thích ${axis}`,
        makeClusterVector(axis, 100 + i, 0.08),
        makeClusterVector(axis, 200 + i, 0.08),
        'Xenova/multilingual-e5-base',
        nowIso,
      );
    }

    // Graph exclusions
    await dataSource.query(
      `INSERT INTO recommendation_friendships (user_id, friend_id, updated_at) VALUES ($1, $2, NOW())`,
      ['user-viewer', 'user-friend'],
    );
    await dataSource.query(
      `INSERT INTO recommendation_pending_requests (requester_id, receiver_id, updated_at) VALUES ($1, $2, NOW())`,
      ['user-pending', 'user-viewer'],
    );
    await dataSource.query(
      `INSERT INTO recommendation_blocks (blocker_id, blocked_id, updated_at) VALUES ($1, $2, NOW())`,
      ['user-blocked', 'user-viewer'],
    );
    await dataSource.query(
      `INSERT INTO recommendation_dismissals (user_id, candidate_id, expires_at, updated_at)
       VALUES ($1, $2, NOW() + INTERVAL '7 days', NOW()),
              ($1, $3, NOW() - INTERVAL '1 day', NOW())`,
      ['user-viewer', 'user-dismissed-active', 'user-dismissed-expired'],
    );

    // Real mutual-friend edges shared between viewer and user-match-supportive (3 mutual friends)
    await dataSource.query(
      `INSERT INTO recommendation_friendships (user_id, friend_id, updated_at)
       VALUES
         ('user-viewer', 'mutual-1', NOW()),
         ('user-match-supportive', 'mutual-1', NOW()),
         ('user-viewer', 'mutual-2', NOW()),
         ('user-match-supportive', 'mutual-2', NOW()),
         ('user-viewer', 'mutual-3', NOW()),
         ('user-match-supportive', 'mutual-3', NOW())`,
    );

    // Graph pair features for common groups & reason codes
    await dataSource.query(
      `INSERT INTO recommendation_pair_features
         (viewer_id, candidate_id, mutual_friend_count, common_group_count, updated_at)
       VALUES ($1, $2, 3, 3, NOW())`,
      ['user-viewer', 'user-match-supportive'],
    );

    // Global fallback candidates (segment_key format: "${locale || 'global'}::${language || 'global'}")
    await dataSource.query(
      `INSERT INTO recommendation_global_fallback_candidates
         (segment_key, candidate_id, fallback_score, rank, locale, language, score_version, generated_at)
       VALUES
         ('global::global', 'user-blocked', 0.99, 1, NULL, NULL, 'v1', NOW()),
         ('global::global', 'user-friend', 0.98, 2, NULL, NULL, 'v1', NOW()),
         ('global::global', 'user-match-supportive', 0.90, 3, NULL, NULL, 'v1', NOW()),
         ('global::global', 'user-pool-00', 0.85, 4, NULL, NULL, 'v1', NOW()),
         ('global::global', 'user-pool-01', 0.80, 5, NULL, NULL, 'v1', NOW())`,
    );
  }

  async function seedGroupScenario() {
    const vectorLiteral = (v: number[]) => `[${v.join(',')}]`;
    const groups = [
      {
        id: 'group-tech',
        name: 'Cộng đồng lập trình TypeScript',
        category: 'TECHNOLOGY',
        tags: ['code', 'backend'],
        privacy: 'PUBLIC',
        members: 120,
        axis: 0,
        seed: 11,
      },
      {
        id: 'group-support',
        name: 'Góc lắng nghe và chữa lành tâm lý',
        category: 'MENTAL_SUPPORT',
        tags: ['chữa lành', 'lắng nghe', 'cảm xúc'],
        privacy: 'PUBLIC',
        members: 120,
        axis: 1,
        seed: 22,
      },
      {
        id: 'group-mindfulness',
        name: 'Thiền định & an yên mỗi ngày',
        category: 'MINDFULNESS',
        tags: ['thiền', 'thư giãn'],
        privacy: 'PUBLIC',
        members: 30,
        axis: 1,
        seed: 33,
      },
      {
        id: 'group-private-secret',
        name: 'Nhóm nội bộ kín',
        category: 'MENTAL_SUPPORT',
        tags: ['healing'],
        privacy: 'PRIVATE',
        members: 500,
        axis: 0,
        seed: 44,
      },
      {
        id: 'group-friend-distant',
        name: 'CLB Chụp ảnh cuối tuần',
        category: 'PHOTOGRAPHY',
        tags: ['camera', 'travel'],
        privacy: 'PUBLIC',
        members: 20,
        axis: 5,
        seed: 55,
      },
    ];

    // Seed viewer profile in axis 0 (close to group-tech)
    await stateRepository.upsertProfileEmbedding(
      'group-viewer',
      'Thích công nghệ, lập trình và âm nhạc thư giãn',
      makeClusterVector(0, 1, 0.02),
      makeClusterVector(0, 2, 0.02),
      'Xenova/multilingual-e5-base',
      new Date().toISOString(),
    );

    for (const g of groups) {
      const vec =
        g.id === 'group-support'
          ? makeClusterVector(g.axis, g.seed, 0.04, { axis: 0, weight: 0.45 })
          : makeClusterVector(g.axis, g.seed, 0.04);
      await dataSource.query(
        `INSERT INTO group_embeddings
           (group_id, name, category, tags_json, privacy, members, semantic_group_text,
            embedding_json, embedding_vector, dimensions, model_name, updated_at)
         VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8::jsonb, $9::vector, $10, $11, NOW())`,
        [
          g.id,
          g.name,
          g.category,
          JSON.stringify(g.tags),
          g.privacy,
          g.members,
          `group: ${g.name}\ncategory: ${g.category}\ntags: ${g.tags.join(', ')}`,
          JSON.stringify(vec),
          vectorLiteral(vec),
          VECTOR_DIMS,
          'Xenova/multilingual-e5-base',
        ],
      );
    }
  }

  it('T1 — verifies pgvector extension, vector(768) columns and HNSW indexes exist', async () => {
    const ext = await dataSource.query(
      `SELECT extname FROM pg_extension WHERE extname = 'vector'`,
    );
    expect(ext).toHaveLength(1);

    const indexes = await dataSource.query(
      `SELECT indexname, indexdef FROM pg_indexes
       WHERE indexname IN (
         'idx_profile_embeddings_embedding_hnsw',
         'idx_group_embeddings_embedding_hnsw'
       )
       ORDER BY indexname`,
    );
    expect(indexes).toHaveLength(2);
    expect(indexes[0].indexdef).toContain('USING hnsw');
    expect(indexes[1].indexdef).toContain('USING hnsw');
  });

  it('T2 — filters friendships, pending requests, blocks and active dismissals via SQL anti-joins while keeping expired dismissals', async () => {
    await seedFriendScenario();

    const res = await queryService.query({
      viewerId: 'user-viewer',
      limit: 20,
    });

    const ids = res.candidates.map((c: any) => c.candidateId);
    expect(res.source).toBe('semantic_online');
    expect(ids).not.toContain('user-viewer');
    expect(ids).not.toContain('user-friend');
    expect(ids).not.toContain('user-pending');
    expect(ids).not.toContain('user-blocked');
    expect(ids).not.toContain('user-dismissed-active');
    expect(ids).toContain('user-dismissed-expired');

    const top = res.candidates.find(
      (c: any) => c.candidateId === 'user-match-supportive',
    );
    expect(top).toBeDefined();
    expect(top.mutualFriendCount).toBe(3);
    expect(top.commonGroupCount).toBe(3);
    expect(top.reasonCodes).toEqual(
      expect.arrayContaining([
        'semantic_retrieval',
        'graph_mutual_friend',
        'graph_common_group',
      ]),
    );
  });

  it('T3 — adapts friend emotion scoring for distress (supportive vs co-rumination penalty) and ignores stale >168h profiles', async () => {
    await seedFriendScenario();

    await dataSource.query(
      `INSERT INTO recommendation_emotion_profiles
         (user_id, risk_score, recent_negativity_score, dominant_emotion, emotion_scores_json, source_event_at, updated_at)
       VALUES
         ('user-viewer', 0.72, 0.75, 'sadness', '{"sadness":0.8,"joy":0.05,"neutral":0.15}'::jsonb, NOW(), NOW()),
         ('user-match-supportive', 0.05, 0.08, 'joy', '{"joy":0.8,"neutral":0.15,"sadness":0.05}'::jsonb, NOW(), NOW()),
         ('user-match-rumination', 0.80, 0.85, 'sadness', '{"sadness":0.85,"anger":0.1,"neutral":0.05}'::jsonb, NOW(), NOW()),
         ('user-match-stale-emotion', 0.05, 0.05, 'joy', '{"joy":0.9}'::jsonb, NOW() - INTERVAL '200 hours', NOW() - INTERVAL '200 hours')`,
    );

    const res = await queryService.query({
      viewerId: 'user-viewer',
      limit: 10,
    });

    const supportive = res.candidates.find(
      (c: any) => c.candidateId === 'user-match-supportive',
    );
    const rumination = res.candidates.find(
      (c: any) => c.candidateId === 'user-match-rumination',
    );
    const stale = res.candidates.find(
      (c: any) => c.candidateId === 'user-match-stale-emotion',
    );

    expect(supportive).toBeDefined();
    expect(rumination).toBeDefined();
    expect(stale).toBeDefined();

    // QueryService.buildOutput omits raw emotionScore; assert via finalScore & reasonCodes
    expect(supportive.reasonCodes).toContain('emotion_supportive_match');
    expect(rumination.reasonCodes).not.toContain('emotion_supportive_match');
    expect(stale.reasonCodes).not.toContain('emotion_supportive_match');
    expect(stale.reasonCodes).not.toContain('emotion_affinity');
    expect(supportive.finalScore).toBeGreaterThan(rumination.finalScore);
  });

  it('T4 — paginates cleanly with Redis semantic_session cursor and falls back to global_fallback for cold-start users', async () => {
    await seedFriendScenario();

    const page1 = await queryService.query({
      viewerId: 'user-viewer',
      limit: 5,
    });
    expect(page1.candidates).toHaveLength(5);
    expect(page1.hasNextPage).toBe(true);
    expect(page1.nextCursor).toBeTruthy();

    const page2 = await queryService.query({
      viewerId: 'user-viewer',
      limit: 5,
      cursor: page1.nextCursor,
    });
    expect(page2.candidates).toHaveLength(5);

    const ids1 = new Set(page1.candidates.map((c: any) => c.candidateId));
    const overlap = page2.candidates.filter((c: any) =>
      ids1.has(c.candidateId),
    );
    expect(overlap).toHaveLength(0);

    // Cold-start user without profile_embeddings row -> must use global_fallback
    const coldRes = await queryService.query({
      viewerId: 'user-brand-new-cold-start',
      limit: 5,
    });
    expect(coldRes.source).toBe('global_fallback');
    expect(coldRes.candidates.length).toBeGreaterThan(0);
    expect(coldRes.candidates[0].reasonCodes).toContain('global_fallback');

    // Existing viewer with no embedding falls back while still filtering friend/blocked
    await dataSource.query(
      `DELETE FROM profile_embeddings WHERE user_id = $1`,
      ['user-viewer'],
    );
    await queryCacheService.invalidateViewer('user-viewer');
    const filteredFallback = await queryService.query({
      viewerId: 'user-viewer',
      limit: 5,
    });
    const fallbackIds = filteredFallback.candidates.map(
      (c: any) => c.candidateId,
    );
    expect(filteredFallback.source).toBe('global_fallback');
    expect(fallbackIds).not.toContain('user-blocked');
    expect(fallbackIds).not.toContain('user-friend');
  });

  it('T5 — caches friend queries in Redis (miss -> hit) and invalidates viewer entries', async () => {
    await seedFriendScenario();

    const req = { viewerId: 'user-viewer', limit: 5 };
    await queryService.query(req);
    const statsAfterMiss = await redis.hgetall(
      'recommendation:query-cache:stats',
    );
    expect(Number(statsAfterMiss.misses || 0)).toBe(1);
    expect(Number(statsAfterMiss.sets || 0)).toBe(1);

    await queryService.query(req);
    const statsAfterHit = await redis.hgetall(
      'recommendation:query-cache:stats',
    );
    expect(Number(statsAfterHit.hits || 0)).toBe(1);

    await queryCacheService.invalidateViewer('user-viewer');
    const statsAfterInv = await redis.hgetall(
      'recommendation:query-cache:stats',
    );
    expect(Number(statsAfterInv.invalidations || 0)).toBe(1);
  });

  it('T6 — recommends public groups with friend boost, distress weight shift and versioned Redis cache invalidation', async () => {
    await seedGroupScenario();

    // 1. Normal state: semantic similarity dominates (0.60 * semantic + 0.30 * social + 0.10 * emotion)
    const normalRes =
      await groupRecommendationService.queryGroupRecommendations({
        viewerId: 'group-viewer',
        limit: 5,
        excludedGroupIds: [],
        friendGroupCounts: { 'group-friend-distant': 4 },
      });

    const normalIds = normalRes.candidates.map((c) => c.groupId);
    expect(normalIds).not.toContain('group-private-secret');
    expect(normalIds).toContain('group-friend-distant');
    expect(normalIds[0]).toBe('group-tech');

    const friendGroup = normalRes.candidates.find(
      (c) => c.groupId === 'group-friend-distant',
    );
    expect(friendGroup?.friendMemberCount).toBe(4);
    expect(friendGroup?.reasonCodes).toContain('friend_in_group');

    // 2. Verify Redis cache hit & version invalidation on group metadata update
    const keysBefore = await redis.keys('rec:groups:v*');
    expect(keysBefore.length).toBeGreaterThan(0);

    await groupRecommendationService.updateGroupMetadata({
      groupId: 'group-tech',
      members: 250,
    });
    const versionAfter = await redis.get('rec:groups:version');
    expect(Number(versionAfter)).toBeGreaterThanOrEqual(1);

    // 3. Distress state (>= 0.45): emotion weight rises to 0.40, boosting MENTAL_SUPPORT / MINDFULNESS
    await dataSource.query(
      `INSERT INTO recommendation_emotion_profiles
         (user_id, risk_score, recent_negativity_score, dominant_emotion, emotion_scores_json, source_event_at, updated_at)
       VALUES ('group-viewer', 0.70, 0.80, 'sadness', '{"sadness":0.85}'::jsonb, NOW(), NOW())`,
    );

    const distressRes =
      await groupRecommendationService.queryGroupRecommendations({
        viewerId: 'group-viewer',
        limit: 5,
        excludedGroupIds: ['group-mindfulness'],
        friendGroupCounts: {},
      });

    const distressIds = distressRes.candidates.map((c) => c.groupId);
    expect(distressIds).not.toContain('group-mindfulness');
    expect(distressIds).not.toContain('group-private-secret');

    const supportGroup = distressRes.candidates.find(
      (c) => c.groupId === 'group-support',
    );
    expect(supportGroup).toBeDefined();
    expect(distressRes.distress).toBeGreaterThanOrEqual(0.45);
    expect(supportGroup?.reasonCodes).toContain('emotion_supportive_group');
    expect(supportGroup?.finalScore).toBeGreaterThan(
      distressRes.candidates.find((c) => c.groupId === 'group-tech')
        ?.finalScore ?? 0,
    );
  });

  it('T7 — measures real pgvector HNSW query latency (P50 / P95 / Max) on 2,000 profiles & 300 groups', async () => {
    await seedFriendScenario();
    await seedGroupScenario();

    const profileTotal = 2000;
    const groupTotal = 300;
    const batchSize = 200;

    // Bulk-seed profile_embeddings (skip already-seeded viewer/matches)
    for (let start = 0; start < profileTotal; start += batchSize) {
      const end = Math.min(profileTotal, start + batchSize);
      const values: string[] = [];
      const params: any[] = [];
      let p = 1;
      for (let i = start; i < end; i++) {
        const vec = makeClusterVector(i % 12, 1000 + i, 0.09);
        const lit = `[${vec.join(',')}]`;
        values.push(
          `($${p++}, $${p++}, $${p++}::jsonb, $${p++}::jsonb, $${p++}::vector, $${p++}::vector, $${p++}, $${p++}, NOW())`,
        );
        params.push(
          `bench-user-${String(i).padStart(4, '0')}`,
          `Hồ sơ mô phỏng cụm sở thích ${i % 12}`,
          JSON.stringify(vec),
          JSON.stringify(vec),
          lit,
          lit,
          VECTOR_DIMS,
          'Xenova/multilingual-e5-base',
        );
      }
      await dataSource.query(
        `INSERT INTO profile_embeddings
           (user_id, semantic_profile_text, embedding_json, query_embedding_json,
            embedding_vector, query_embedding_vector, dimensions, model_name, updated_at)
         VALUES ${values.join(', ')}
         ON CONFLICT (user_id) DO NOTHING`,
        params,
      );
    }

    // Bulk-seed group_embeddings
    for (let start = 0; start < groupTotal; start += batchSize) {
      const end = Math.min(groupTotal, start + batchSize);
      const values: string[] = [];
      const params: any[] = [];
      let p = 1;
      const categories = [
        'TECHNOLOGY',
        'MUSIC',
        'MENTAL_SUPPORT',
        'MINDFULNESS',
        'BOOKS_WRITING',
        'SPORTS_HEALTH',
      ];
      for (let i = start; i < end; i++) {
        const vec = makeClusterVector(i % 12, 5000 + i, 0.09);
        const lit = `[${vec.join(',')}]`;
        const cat = categories[i % categories.length];
        values.push(
          `($${p++}, $${p++}, $${p++}, $${p++}::jsonb, 'PUBLIC', $${p++}, $${p++}, $${p++}::jsonb, $${p++}::vector, $${p++}, $${p++}, NOW())`,
        );
        params.push(
          `bench-group-${String(i).padStart(4, '0')}`,
          `Cộng đồng mô phỏng #${i}`,
          cat,
          JSON.stringify([cat.toLowerCase(), 'community']),
          10 + (i % 500),
          `group: Cộng đồng mô phỏng #${i}\ncategory: ${cat}`,
          JSON.stringify(vec),
          lit,
          VECTOR_DIMS,
          'Xenova/multilingual-e5-base',
        );
      }
      await dataSource.query(
        `INSERT INTO group_embeddings
           (group_id, name, category, tags_json, privacy, members, semantic_group_text,
            embedding_json, embedding_vector, dimensions, model_name, updated_at)
         VALUES ${values.join(', ')}
         ON CONFLICT (group_id) DO NOTHING`,
        params,
      );
    }

    await dataSource.query(`ANALYZE profile_embeddings;`);
    await dataSource.query(`ANALYZE group_embeddings;`);

    const [{ count: profileCount }] = await dataSource.query(
      `SELECT COUNT(*)::int AS count FROM profile_embeddings`,
    );
    const [{ count: groupCount }] = await dataSource.query(
      `SELECT COUNT(*)::int AS count FROM group_embeddings`,
    );

    // Check PostgreSQL query plan for pgvector HNSW usage
    const probeLit = `[${makeClusterVector(0, 2, 0.03).join(',')}]`;
    const friendPlanRows = await dataSource.query(
      `EXPLAIN (ANALYZE)
       SELECT pe.user_id, 1 - (pe.embedding_vector <=> $1::vector) AS score
       FROM profile_embeddings pe
       WHERE pe.user_id <> 'user-viewer'
         AND pe.embedding_vector IS NOT NULL
         AND pe.dimensions = 768
         AND NOT EXISTS (
           SELECT 1 FROM recommendation_friendships rf
           WHERE (rf.user_id = 'user-viewer' AND rf.friend_id = pe.user_id)
              OR (rf.user_id = pe.user_id AND rf.friend_id = 'user-viewer')
         )
         AND NOT EXISTS (
           SELECT 1 FROM recommendation_blocks rb
           WHERE (rb.blocker_id = 'user-viewer' AND rb.blocked_id = pe.user_id)
              OR (rb.blocker_id = pe.user_id AND rb.blocked_id = 'user-viewer')
         )
       ORDER BY pe.embedding_vector <=> $1::vector ASC
       LIMIT 40`,
      [probeLit],
    );
    const groupPlanRows = await dataSource.query(
      `EXPLAIN (ANALYZE)
       SELECT ge.group_id, 1 - (ge.embedding_vector <=> $1::vector) AS score
       FROM group_embeddings ge
       WHERE ge.privacy = 'PUBLIC'
         AND ge.embedding_vector IS NOT NULL
         AND ge.dimensions = 768
       ORDER BY ge.embedding_vector <=> $1::vector ASC
       LIMIT 40`,
      [probeLit],
    );
    const friendPlanText = friendPlanRows
      .map((r: any) => r['QUERY PLAN'])
      .join('\n');
    const groupPlanText = groupPlanRows
      .map((r: any) => r['QUERY PLAN'])
      .join('\n');

    const iterations = 30;
    const friendTimes: number[] = [];
    const groupTimes: number[] = [];

    // Warm-up
    await queryService.query({ viewerId: 'user-viewer', limit: 20 });
    await queryCacheService.invalidateViewer('user-viewer');
    await groupRecommendationService.queryGroupRecommendations({
      viewerId: 'group-viewer',
      limit: 10,
      friendGroupCounts: { 'group-friend-distant': 2 },
    });

    for (let i = 0; i < iterations; i++) {
      await queryCacheService.invalidateViewer('user-viewer');
      const t0 = performance.now();
      await queryService.query({ viewerId: 'user-viewer', limit: 20 });
      friendTimes.push(performance.now() - t0);
    }

    for (let i = 0; i < iterations; i++) {
      await redis.incr('rec:groups:version');
      const t0 = performance.now();
      await groupRecommendationService.queryGroupRecommendations({
        viewerId: 'group-viewer',
        limit: 10,
        friendGroupCounts: { 'group-friend-distant': 2 },
      });
      groupTimes.push(performance.now() - t0);
    }

    friendTimes.sort((a, b) => a - b);
    groupTimes.sort((a, b) => a - b);

    const summary = {
      dataset: {
        profileEmbeddings: profileCount,
        groupEmbeddings: groupCount,
        dimensions: VECTOR_DIMS,
      },
      hnswIndexUsed: {
        friends: friendPlanText.includes(
          'idx_profile_embeddings_embedding_hnsw',
        ),
        groups: groupPlanText.includes('idx_group_embeddings_embedding_hnsw'),
      },
      iterations,
      friendsUncachedMs: {
        min: Number(friendTimes[0].toFixed(2)),
        p50: percentile(friendTimes, 50),
        p95: percentile(friendTimes, 95),
        max: Number(friendTimes[friendTimes.length - 1].toFixed(2)),
      },
      groupsUncachedMs: {
        min: Number(groupTimes[0].toFixed(2)),
        p50: percentile(groupTimes, 50),
        p95: percentile(groupTimes, 95),
        max: Number(groupTimes[groupTimes.length - 1].toFixed(2)),
      },
    };

    console.log(`[E2E LATENCY SUMMARY] ${JSON.stringify(summary, null, 2)}`);

    expect(profileCount).toBeGreaterThanOrEqual(2000);
    expect(groupCount).toBeGreaterThanOrEqual(300);
    expect(summary.friendsUncachedMs.p95).toBeLessThan(2000);
    expect(summary.groupsUncachedMs.p95).toBeLessThan(2000);
  });
});
