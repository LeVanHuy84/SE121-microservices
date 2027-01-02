import * as fs from 'node:fs';
import { resolve } from 'node:path';
import { Client as ElasticClient } from '@elastic/elasticsearch';
import * as mongoose from 'mongoose';
import Redis from 'ioredis';
import { Client as PgClient } from 'pg';
import { loadGeneratedUsers } from './generated-users';
import {
  loadSeedEnvFile,
  loadServiceEnvFallback,
  resolveHostForRunner,
} from './seed-env';
import {
  ModerationAction,
  ModerationLabel,
  Severity,
} from '../../packages/dtos/src/social/enums/moderation.enum';
import {
  POST_INDEX,
  PostMapping,
} from '../../apps/search-recommendation-service/src/modules/search/post/post.mapping';
import {
  USER_INDEX,
  UserIndexMapping,
} from '../../apps/search-recommendation-service/src/modules/search/user/user.mapping';

const DATASET_PATH = resolve(__dirname, '../data/prod-feed-moderated.json');
const MUSIC_DATA_PATH = resolve(__dirname, '../data/music-feature.json');

interface PhobertSample {
  sourceIndex: number;
  content: string;
  moderation: {
    action: ModerationAction;
    label: ModerationLabel;
    isViolation: boolean;
    mentalHealthSupport: boolean;
    confidence: number;
    violations: { category: string; reason: string }[];
    maxSeverity: Severity;
    displayMessage: string;
    source: string;
  };
  prediction: {
    dominantEmotion: string;
    primaryEmotion: string;
    secondaryEmotions?: string[];
    emotionScores: {
      joy: number;
      sadness: number;
      disgust: number;
      anger: number;
      fear: number;
      surprise: number;
      neutral: number;
    };
    confidence: number;
  };
}

interface PhobertResultsFile {
  results: PhobertSample[];
}

const DEFAULT_POST_COUNT = 1500;
const DEFAULT_FEED_ITEMS_PER_USER = 50;
const FEED_LOOKBACK_MS = 14 * 24 * 60 * 60 * 1000;

function deterministicUnitRandom(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function parseNumericArg(flagName: string, fallback: number): number {
  const prefix = `--${flagName}=`;
  const arg = process.argv.find((item) => item.startsWith(prefix));
  if (!arg) {
    return fallback;
  }
  const parsed = Number(arg.slice(prefix.length));
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

async function deleteRedisKeysByPattern(
  redis: Redis,
  pattern: string,
): Promise<number> {
  let cursor = '0';
  let deleted = 0;

  do {
    const [nextCursor, keys] = await redis.scan(
      cursor,
      'MATCH',
      pattern,
      'COUNT',
      500,
    );
    cursor = nextCursor;

    if (keys.length > 0) {
      deleted += await redis.del(...keys);
    }
  } while (cursor !== '0');

  return deleted;
}

function connectMongoForRunner(uri: string, dbName: string) {
  const resolvedUri = resolveHostForRunner(uri, 'mongodb');
  const isLoopback =
    /^mongodb:\/\/(?:[^/?#]*@)?(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?=[/?#]|$)/i.test(
      resolvedUri,
    );

  // The replica set advertises Docker DNS, which is unavailable to a host runner.
  return mongoose
    .createConnection(resolvedUri, {
      dbName,
      ...(isLoopback ? { directConnection: true } : {}),
    })
    .asPromise();
}

function buildRedisConfig(env: Record<string, string>) {
  const rawHost =
    env.REDIS_HOST || env.POST_REDIS_HOST || process.env.REDIS_HOST || '127.0.0.1';
  const rawPort =
    env.REDIS_PORT || env.POST_REDIS_PORT || process.env.REDIS_PORT || '6379';
  return {
    host: resolveHostForRunner(rawHost.trim(), 'redis'),
    port: Number(rawPort) || 6379,
  };
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function deterministicPostId(index: number): string {
  return `99999999-9999-4999-8999-${String(index + 1).padStart(12, '0')}`;
}

const PG_EMOTIONS = new Set([
  'JOY',
  'SADNESS',
  'ANGER',
  'FEAR',
  'SURPRISE',
  'DISGUST',
  'NEUTRAL',
]);

function normalizePgEmotion(label?: string): string {
  const normalized = (label || 'neutral').trim().toUpperCase();
  return PG_EMOTIONS.has(normalized) ? normalized : 'NEUTRAL';
}

async function main() {
  const reset = process.argv.includes('--reset');
  const numPosts = parseNumericArg('posts', DEFAULT_POST_COUNT);
  const feedItemsPerUser = parseNumericArg(
    'feed-items',
    DEFAULT_FEED_ITEMS_PER_USER,
  );

  const seedEnv = loadSeedEnvFile();
  const hasSeedEnv = (key: string) => Boolean(seedEnv.env[key]?.trim());

  const contentFeedFallback =
    hasSeedEnv('CONTENT_FEED_MONGODB_URI') &&
    hasSeedEnv('CONTENT_FEED_POSTGRES_URL') &&
    hasSeedEnv('REDIS_HOST') &&
    hasSeedEnv('REDIS_PORT')
      ? {}
      : loadServiceEnvFallback('content-feed-service');
  const emotionFallback = hasSeedEnv('EMOTION_MONGODB_URI')
    ? {}
    : loadServiceEnvFallback('emotion-intelligence-service');
  const userSocialFallback = hasSeedEnv('USER_SOCIAL_DATABASE_URL')
    ? {}
    : loadServiceEnvFallback('user-social-service');
  const searchRecFallback =
    hasSeedEnv('SEARCH_REC_DATABASE_URL') && hasSeedEnv('ES_NODE')
      ? {}
      : loadServiceEnvFallback('search-recommendation-service');

  const feedMongoUri =
    seedEnv.env.CONTENT_FEED_MONGODB_URI?.trim() ||
    contentFeedFallback.MONGODB_URI;
  const feedPgUrl =
    seedEnv.env.CONTENT_FEED_POSTGRES_URL?.trim() ||
    contentFeedFallback.POSTGRES_URL;
  const emotionMongoUri =
    seedEnv.env.EMOTION_MONGODB_URI?.trim() || emotionFallback.MONGODB_URI;
  const userSocialPgUrl =
    seedEnv.env.USER_SOCIAL_DATABASE_URL?.trim() ||
    userSocialFallback.DATABASE_URL;
  const searchRecPgUrl =
    seedEnv.env.SEARCH_REC_DATABASE_URL?.trim() ||
    searchRecFallback.DATABASE_URL;
  const esNode = resolveHostForRunner(
    seedEnv.env.ES_NODE?.trim() ||
      searchRecFallback.ES_NODE ||
      process.env.ES_NODE ||
      'http://127.0.0.1:9200',
    'elasticsearch',
  );
  const esUser =
    seedEnv.env.ES_USER?.trim() || searchRecFallback.ES_USER?.trim();
  const esPass =
    seedEnv.env.ES_PASS?.trim() || searchRecFallback.ES_PASS?.trim();
  const redisCfg = buildRedisConfig({
    ...contentFeedFallback,
    ...(seedEnv.env.REDIS_HOST ? { REDIS_HOST: seedEnv.env.REDIS_HOST } : {}),
    ...(seedEnv.env.REDIS_PORT ? { REDIS_PORT: seedEnv.env.REDIS_PORT } : {}),
  });

  if (!feedMongoUri) {
    throw new Error(
      'Missing CONTENT_FEED_MONGODB_URI in seed-data/.env.seed (or MONGODB_URI in apps/content-feed-service/.env*)',
    );
  }
  if (!feedPgUrl) {
    throw new Error(
      'Missing CONTENT_FEED_POSTGRES_URL in seed-data/.env.seed (or POSTGRES_URL in apps/content-feed-service/.env*)',
    );
  }
  if (!emotionMongoUri) {
    throw new Error(
      'Missing EMOTION_MONGODB_URI in seed-data/.env.seed (or MONGODB_URI in apps/emotion-intelligence-service/.env*)',
    );
  }
  if (!userSocialPgUrl) {
    throw new Error(
      'Missing USER_SOCIAL_DATABASE_URL in seed-data/.env.seed (or DATABASE_URL in apps/user-social-service/.env*)',
    );
  }
  if (!searchRecPgUrl) {
    throw new Error(
      'Missing SEARCH_REC_DATABASE_URL in seed-data/.env.seed (or DATABASE_URL in apps/search-recommendation-service/.env*)',
    );
  }

  const users = loadGeneratedUsers();
  const userIds = users.map((u) => u.userId.trim());
  console.log('================================================================');
  console.log('  SEED PRODUCTION DATA (GENERATED USERS)');
  console.log('================================================================');
  console.log(`Seed env file:       ${seedEnv.path ?? '(fallback to apps/*/.env*)'}`);
  console.log(`Generated users:     ${userIds.length}`);
  console.log(`Posts to seed:       ${numPosts}`);
  console.log(`Feed items / user:   ${feedItemsPerUser}`);
  console.log(`Reset mode:          ${reset ? 'ON' : 'OFF'}`);
  console.log(`Redis:               ${redisCfg.host}:${redisCfg.port}`);
  console.log(`Elasticsearch:       ${esNode}`);

  if (!fs.existsSync(DATASET_PATH)) {
    throw new Error(`Moderated dataset missing at ${DATASET_PATH}. Run prepare-prod-feed-moderation.py first.`);
  }

  const parsedDataset = JSON.parse(
    fs.readFileSync(DATASET_PATH, 'utf-8'),
  ) as PhobertResultsFile;
  if (!Array.isArray(parsedDataset.results)) {
    throw new Error('Moderated dataset must contain a results array.');
  }
  const samples = parsedDataset.results.slice(0, numPosts);

  if (samples.length < numPosts) {
    throw new Error(
      `Expected at least ${numPosts} samples in dataset, got ${samples.length}`,
    );
  }

  const sourceIndices = new Set<number>();
  for (const [index, sample] of samples.entries()) {
    const moderation = sample?.moderation;
    if (
      !Number.isSafeInteger(sample?.sourceIndex) || sample.sourceIndex < 0 ||
      sourceIndices.has(sample.sourceIndex) ||
      typeof sample.content !== 'string' || !sample.content.trim() ||
      !sample.prediction || !moderation ||
      !Object.values(ModerationAction).includes(moderation.action) ||
      !Object.values(ModerationLabel).includes(moderation.label) ||
      !Object.values(Severity).includes(moderation.maxSeverity) ||
      typeof moderation.source !== 'string' || !moderation.source || moderation.source === 'keyword_only' ||
      typeof moderation.isViolation !== 'boolean' || typeof moderation.mentalHealthSupport !== 'boolean' ||
      !Number.isFinite(moderation.confidence) ||
      !Array.isArray(moderation.violations) || typeof moderation.displayMessage !== 'string'
    ) {
      throw new Error(`Missing or invalid moderation at dataset row ${index + 1}.`);
    }
    sourceIndices.add(sample.sourceIndex);
  }

  const redis = new Redis({
    host: redisCfg.host,
    port: redisCfg.port,
    lazyConnect: true,
  });
  await redis.connect();
  console.log('Connected to Redis.');

  const feedConn = await connectMongoForRunner(feedMongoUri, 'se121_content_feed');
  console.log('Connected to MongoDB [se121_content_feed].');

  const emotionConn = await connectMongoForRunner(
    emotionMongoUri,
    'emotion_intelligence_service',
  );
  console.log('Connected to MongoDB [emotion_intelligence_service].');

  const feedPg = new PgClient({
    connectionString: resolveHostForRunner(feedPgUrl, 'postgres'),
  });
  await feedPg.connect();
  console.log('Connected to PostgreSQL [content-feed-service].');

  const userSocialPg = new PgClient({
    connectionString: resolveHostForRunner(userSocialPgUrl, 'postgres'),
  });
  await userSocialPg.connect();
  console.log('Connected to PostgreSQL [user-social-service].');

  const searchRecPg = new PgClient({
    connectionString: resolveHostForRunner(searchRecPgUrl, 'postgres'),
  });
  await searchRecPg.connect();
  console.log('Connected to PostgreSQL [search-recommendation-service].');

  const elasticClient = new ElasticClient({
    node: esNode,
    ...(esUser && esPass ? { auth: { username: esUser, password: esPass } } : {}),
  });

  try {
    const postSnapshotCol = feedConn.collection('post_snapshots');
    const feedItemCol = feedConn.collection('feed_items');
    const emotionProfileCol = emotionConn.collection('user_emotion_profiles');
    const emotionSnapshotCol = emotionConn.collection('user_emotion_snapshots');

    if (reset) {
      console.log('\n[--reset] Clearing existing posts, feeds, and trending Redis...');
      const resetCandidates = [
        'posts',
        'post_stats',
        'comments',
        'comment_stats',
        'reactions',
        'shares',
        'share_stats',
        'edit_histories',
        'post_group_info',
        'reports',
      ];
      const existingTablesRes = await feedPg.query<{ table_name: string }>(
        `
          SELECT table_name
          FROM information_schema.tables
          WHERE table_schema = current_schema()
            AND table_name = ANY($1::text[])
        `,
        [resetCandidates],
      );
      const tableNames = existingTablesRes.rows.map((row) => row.table_name);
      if (tableNames.length > 0) {
        const quotedTables = tableNames
          .map((t) => `"${t.replaceAll('"', '""')}"`)
          .join(', ');
        await feedPg.query(
          `TRUNCATE TABLE ${quotedTables} RESTART IDENTITY CASCADE`,
        );
        console.log(`[--reset] Truncated PostgreSQL tables: ${tableNames.join(', ')}`);
      }

      const deletedSnapshots = await postSnapshotCol.deleteMany({});
      const deletedFeedItems = await feedItemCol.deleteMany({});
      console.log(
        `[--reset] Deleted MongoDB docs: ${deletedSnapshots.deletedCount} post_snapshots, ${deletedFeedItems.deletedCount} feed_items.`,
      );

      const [
        deletedEmotionProfiles,
        deletedEmotionSnapshots,
        deletedRiskStates,
        deletedAnalyticsSnapshots,
        deletedInterventionLogs,
        deletedEmotionFeedback,
        deletedProcessedEvents,
      ] = await Promise.all([
        emotionProfileCol.deleteMany({}),
        emotionSnapshotCol.deleteMany({}),
        emotionConn.collection('user_risk_states').deleteMany({}),
        emotionConn.collection('emotion_analytics_snapshots').deleteMany({}),
        emotionConn.collection('intervention_logs').deleteMany({}),
        emotionConn.collection('emotion-feedback').deleteMany({}),
        emotionConn.collection('processed_events').deleteMany({}),
      ]);
      console.log(
        `[--reset] Cleared emotion MongoDB collections: ` +
          `${deletedEmotionProfiles.deletedCount} user_emotion_profiles, ` +
          `${deletedEmotionSnapshots.deletedCount} user_emotion_snapshots, ` +
          `${deletedRiskStates.deletedCount} user_risk_states, ` +
          `${deletedAnalyticsSnapshots.deletedCount} emotion_analytics_snapshots, ` +
          `${deletedInterventionLogs.deletedCount} intervention_logs, ` +
          `${deletedEmotionFeedback.deletedCount} emotion-feedback, ` +
          `${deletedProcessedEvents.deletedCount} processed_events ` +
          `(kept emergency_hotlines & intervention_resources).`,
      );

      await redis.del('post:score');
      const deletedRedis =
        (await deleteRedisKeysByPattern(redis, 'post:rank:*')) +
        (await deleteRedisKeysByPattern(redis, 'post:meta:*')) +
        (await deleteRedisKeysByPattern(redis, 'post:engagement:*')) +
        (await deleteRedisKeysByPattern(redis, 'post:emotion:*:score'));
      const deletedEmotionRedis =
        (await deleteRedisKeysByPattern(redis, 'cache:emotion:features:*')) +
        (await deleteRedisKeysByPattern(redis, 'emotion:longitudinal:*')) +
        (await deleteRedisKeysByPattern(redis, 'chatbot:emotion:*'));
      console.log(
        `[--reset] Cleared Redis keys (post:score + ${deletedRedis} trending, ${deletedEmotionRedis} emotion).`,
      );
    }

    // 1. Ensure users & profiles exist in user-social-service (do NOT mutate friendships; use real graph from simulate-social.js)
    console.log('\nEnsuring generated users & profiles in user-social-service...');
    for (let i = 0; i < users.length; i++) {
      const user = users[i];
      const uid = user.userId.trim();
      const email = user.email?.trim() || `${uid}@sentimeta.local`;

      await userSocialPg.query(
        `INSERT INTO users (id, email, user_status)
         VALUES ($1::varchar, $2::varchar, 'ACTIVE')
         ON CONFLICT (id) DO NOTHING`,
        [uid, email],
      );

      await userSocialPg.query(
        `INSERT INTO profiles (user_id, first_name, last_name)
         SELECT $1::varchar, $2::varchar, $3::varchar
         WHERE NOT EXISTS (SELECT 1 FROM profiles WHERE user_id = $1::varchar)`,
        [uid, 'User', `${i + 1}`],
      );
    }
    console.log(`Ensured ${userIds.length} generated users & profiles (friendships left untouched).`);

    // 2. Build posts + post_snapshots + post_stats
    console.log(`\nSeeding ${numPosts} posts (PostgreSQL + MongoDB post_snapshots)...`);
    const now = Date.now();

    const snapshotDocs = samples.map((sample, idx) => {
      const postId = deterministicPostId(sample.sourceIndex);
      const authorId = userIds[sample.sourceIndex % userIds.length];
      const moderation = sample.moderation;
      const pred = sample.prediction;
      const dominant = (pred.dominantEmotion || 'neutral').toLowerCase();
      const confidence = pred.confidence || 0.8;
      const scores = pred.emotionScores || {
        joy: 0.1,
        sadness: 0.1,
        disgust: 0.05,
        anger: 0.05,
        fear: 0.05,
        surprise: 0.05,
        neutral: 0.6,
      };

      // Spread posts naturally across the last 14 days (denser in recent days, with deterministic jitter).
      const recencyProgress = (numPosts - 1 - idx) / Math.max(1, numPosts - 1);
      const weightedOffsetMs = Math.pow(recencyProgress, 1.65) * FEED_LOOKBACK_MS;
      const jitterMs =
        (deterministicUnitRandom(sample.sourceIndex + idx * 17) - 0.5) *
        8 *
        60 *
        60 *
        1000;
      const clampedOffsetMs = Math.min(
        FEED_LOOKBACK_MS,
        Math.max(5 * 60 * 1000, weightedOffsetMs + jitterMs),
      );
      const postCreatedAt = new Date(now - clampedOffsetMs);
      const rank = idx + 1;
      const viralFactor = Math.floor(12000 / Math.pow(rank, 0.42));
      const noise = (idx * 37) % 73;
      const baseReactions = Math.max(10, viralFactor + noise);
      const comments = 0;
      const shares = 0;
      const likes = Math.floor(baseReactions * 0.65);
      const loves = Math.floor(baseReactions * 0.2);
      const hahas = Math.floor(baseReactions * 0.08);
      const wows = Math.floor(baseReactions * 0.04);
      const sads =
        dominant === 'sadness' ? Math.floor(baseReactions * 0.25) : idx % 3;
      const angrys =
        dominant === 'anger' ? Math.floor(baseReactions * 0.2) : idx % 2;
      const reactions = likes + loves + hahas + wows + sads + angrys;

      return {
        _id: new mongoose.Types.ObjectId(),
        postId,
        userId: authorId,
        audience: 'PUBLIC',
        content: sample.content,
        mediaPreviews: [],
        mediaRemaining: 0,
        emotionFeature: {
          primaryEmotion: dominant,
          label: dominant,
          confidence,
          scores,
          secondaryEmotions: pred.secondaryEmotions || [],
          isSarcasmOrConflict: false,
          mentalHealthRiskLevel:
            dominant === 'sadness' && confidence > 0.8 ? 'medium' : 'none',
        },
        moderation,
        moderationAction: moderation.action,
        hasWarning:
          moderation.action === ModerationAction.ALLOW_WITH_WARNING ||
          moderation.action === ModerationAction.ALLOW_WITH_SUPPORT,
        needsMentalSupport:
          moderation.mentalHealthSupport ||
          moderation.action === ModerationAction.ALLOW_WITH_SUPPORT,
        warningReason: moderation.displayMessage || null,
        postCreatedAt,
        stats: {
          reactions,
          likes,
          loves,
          hahas,
          wows,
          angrys,
          sads,
          comments,
          shares,
        },
        createdAt: postCreatedAt,
        updatedAt: postCreatedAt,
      };
    });

    // Upsert the post, stats and its moderation record in the same transaction.
    const hiddenPostIds: string[] = [];
    for (const chunk of chunkArray(snapshotDocs, 100)) {
      await feedPg.query('BEGIN');
      try {
        for (const snap of chunk) {
          const pgEmotion = normalizePgEmotion(snap.emotionFeature.label);
          const post = await feedPg.query<{ is_deleted: boolean }>(
            `INSERT INTO posts (
              id, user_id, group_id, feeling, content, media, audience,
              main_emotion, moderation_action, has_warning, needs_mental_support,
              warning_reason, is_deleted, created_at, updated_at
            ) VALUES (
              $1::uuid, $2::varchar, NULL, $3, $4, '[]'::jsonb, 'PUBLIC',
              $5, $6, $7, $8, $9, $10, $11, $11
            )
            ON CONFLICT (id) DO UPDATE SET
              user_id = EXCLUDED.user_id,
              content = EXCLUDED.content,
              main_emotion = EXCLUDED.main_emotion,
              moderation_action = EXCLUDED.moderation_action,
              has_warning = EXCLUDED.has_warning,
              needs_mental_support = EXCLUDED.needs_mental_support,
              warning_reason = EXCLUDED.warning_reason,
              is_deleted = posts.is_deleted OR EXCLUDED.is_deleted,
              updated_at = EXCLUDED.updated_at
            RETURNING is_deleted`,
            [
              snap.postId,
              snap.userId,
              pgEmotion,
              snap.content,
              pgEmotion,
              snap.moderationAction,
              snap.hasWarning,
              snap.needsMentalSupport,
              snap.warningReason,
              snap.moderationAction === ModerationAction.HARD_BLOCK,
              snap.postCreatedAt,
            ],
          );
          if (post.rows[0].is_deleted) hiddenPostIds.push(snap.postId);

          await feedPg.query(
            `INSERT INTO content_moderations (
              id, user_id, target_id, target_type, is_violation, action, label,
              mental_health_support, violations, max_severity, confidence,
              display_message, created_at
            ) VALUES (
              $1::uuid, $2, $1::uuid, 'POST', $3, $4, $5,
              $6, $7::jsonb, $8, $9, $10, $11
            )
            ON CONFLICT (id) DO UPDATE SET
              user_id = EXCLUDED.user_id,
              is_violation = EXCLUDED.is_violation,
              action = EXCLUDED.action,
              label = EXCLUDED.label,
              mental_health_support = EXCLUDED.mental_health_support,
              violations = EXCLUDED.violations,
              max_severity = EXCLUDED.max_severity,
              confidence = EXCLUDED.confidence,
              display_message = EXCLUDED.display_message`,
            [
              snap.postId,
              snap.userId,
              snap.moderation.isViolation,
              snap.moderationAction,
              snap.moderation.label,
              snap.needsMentalSupport,
              JSON.stringify(snap.moderation.violations),
              snap.moderation.maxSeverity,
              snap.moderation.confidence,
              snap.warningReason,
              snap.postCreatedAt,
            ],
          );

          await feedPg.query(
            `INSERT INTO post_stats (
              post_id, reactions, likes, loves, hahas, wows, sads, angrys, comments, shares, reports
            ) VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10, 0)
            ON CONFLICT (post_id) DO UPDATE SET
              reactions = EXCLUDED.reactions,
              likes = EXCLUDED.likes,
              loves = EXCLUDED.loves,
              hahas = EXCLUDED.hahas,
              wows = EXCLUDED.wows,
              sads = EXCLUDED.sads,
              angrys = EXCLUDED.angrys,
              comments = EXCLUDED.comments,
              shares = EXCLUDED.shares`,
            [
              snap.postId,
              snap.stats.reactions,
              snap.stats.likes,
              snap.stats.loves,
              snap.stats.hahas,
              snap.stats.wows,
              snap.stats.sads,
              snap.stats.angrys,
              snap.stats.comments,
              snap.stats.shares,
            ],
          );
        }
        await feedPg.query('COMMIT');
      } catch (err) {
        await feedPg.query('ROLLBACK');
        throw err;
      }
    }
    console.log(`Upserted ${snapshotDocs.length} posts, stats & moderation records in PostgreSQL.`);

    const hiddenPosts = new Set(hiddenPostIds);
    const visibleSnapshots = snapshotDocs.filter((post) => !hiddenPosts.has(post.postId));
    const effectiveFeedItemsPerUser = Math.min(feedItemsPerUser, visibleSnapshots.length);

    if (hiddenPostIds.length) {
      // Remove copies that may have been published by a seed run before moderation.
      const filter = { postId: { $in: hiddenPostIds } };
      await Promise.all([
        postSnapshotCol.deleteMany(filter),
        feedItemCol.deleteMany(filter),
        feedConn.collection('share_snapshots').deleteMany(filter),
      ]);
      if (await elasticClient.indices.exists({ index: POST_INDEX })) {
        const deleted = await elasticClient.deleteByQuery({
          index: POST_INDEX,
          query: { ids: { values: hiddenPostIds } },
          refresh: true,
        });
        if (deleted.timed_out || deleted.failures?.length) {
          throw new Error('Failed to remove hidden posts from Elasticsearch.');
        }
      }
      for (const ids of chunkArray(hiddenPostIds, 250)) {
        const pipeline = redis.pipeline();
        pipeline.zrem('post:score', ...ids);
        pipeline.zrem('post:fresh', ...ids);
        for (const emotion of PG_EMOTIONS) {
          pipeline.zrem(`post:emotion:${emotion.toLowerCase()}:score`, ...ids);
          pipeline.zrem(`post:score:emotion:${emotion.toLowerCase()}`, ...ids);
        }
        for (const id of ids) {
          pipeline.del(`post:rank:${id}`, `post:meta:${id}`, `post:engagement:${id}`, `cache:post:${id}`, `emotion:post:${id}`, `share:post:${id}`);
        }
        const replies = await pipeline.exec();
        if (!replies || replies.some(([error]) => error)) {
          throw new Error('Failed to remove hidden posts from Redis.');
        }
      }
      console.log(`Excluded ${hiddenPostIds.length} hidden posts from feed, trending & search.`);
    }

    // Upsert into MongoDB post_snapshots
    const snapshotMap = new Map<string, mongoose.Types.ObjectId>();
    for (const chunk of chunkArray(visibleSnapshots, 250)) {
      await postSnapshotCol.bulkWrite(
        chunk.map((snap) => ({
          updateOne: {
            filter: { postId: snap.postId },
            update: {
              $set: {
                userId: snap.userId,
                audience: snap.audience,
                content: snap.content,
                mediaPreviews: snap.mediaPreviews,
                mediaRemaining: snap.mediaRemaining,
                emotionFeature: snap.emotionFeature,
                moderationAction: snap.moderationAction,
                hasWarning: snap.hasWarning,
                needsMentalSupport: snap.needsMentalSupport,
                warningReason: snap.warningReason,
                postCreatedAt: snap.postCreatedAt,
                stats: snap.stats,
                updatedAt: snap.updatedAt,
              },
              $setOnInsert: {
                _id: snap._id,
                postId: snap.postId,
                createdAt: snap.createdAt,
              },
            },
            upsert: true,
          },
        })),
        { ordered: false },
      );
    }

    const storedSnapshots = await postSnapshotCol
      .find(
        { postId: { $in: visibleSnapshots.map((s) => s.postId) } },
        { projection: { _id: 1, postId: 1 } },
      )
      .toArray();
    for (const doc of storedSnapshots) {
      snapshotMap.set(String(doc.postId), doc._id as mongoose.Types.ObjectId);
    }
    console.log(`Upserted ${visibleSnapshots.length} post_snapshots in MongoDB.`);

    // 3. Prewarm Redis Trending ZSETs and Hashes
    console.log('\nPrewarming Redis Trending ZSETs & Hashes...');
    for (const chunk of chunkArray(visibleSnapshots, 250)) {
      const pipeline = redis.pipeline();
      for (const snap of chunk) {
        const postId = snap.postId;
        const dominant = snap.emotionFeature.label;
        const trendingScore = Math.max(
          1,
          snap.stats.likes + snap.stats.comments * 3 + snap.stats.shares * 4,
        );

        pipeline.zadd('post:score', trendingScore, postId);
        pipeline.del(`cache:post:${postId}`);
        pipeline.hset(`post:rank:${postId}`, {
          label: dominant,
          scores: JSON.stringify(snap.emotionFeature.scores),
          confidence: snap.emotionFeature.confidence.toString(),
          dominantScene: 'general',
          riskHintLevel:
            snap.emotionFeature.mentalHealthRiskLevel === 'medium'
              ? 'MEDIUM'
              : 'NONE',
          mentalHealthRiskLevel: snap.emotionFeature.mentalHealthRiskLevel,
          authorId: snap.userId,
          moderationAction: snap.moderationAction,
          needsMentalSupport: String(snap.needsMentalSupport),
        });
        pipeline.expire(`post:rank:${postId}`, 86400 * 30);

        pipeline.hset(`post:meta:${postId}`, {
          createdAt: snap.postCreatedAt.getTime().toString(),
          lastStatAt: snap.postCreatedAt.getTime().toString(),
        });
        pipeline.expire(`post:meta:${postId}`, 86400 * 30);

        pipeline.hset(`post:engagement:${postId}`, {
          reactions: snap.stats.reactions.toString(),
          comments: snap.stats.comments.toString(),
          shares: snap.stats.shares.toString(),
        });
        pipeline.expire(`post:engagement:${postId}`, 86400 * 30);

        if (dominant) {
          const emotionKey = `post:emotion:${dominant}:score`;
          pipeline.zadd(emotionKey, trendingScore, postId);
          pipeline.expire(emotionKey, 86400 * 30);
        }
      }
      await pipeline.exec();
    }
    console.log(`Prewarmed ${visibleSnapshots.length} trending posts in Redis.`);

    // 4. Personal Feed (feed_items) for generated users using REAL friendships
    console.log('\nSeeding personal feed_items for generated users (using real friendships)...');
    if (!reset) {
      await feedItemCol.deleteMany({
        userId: { $in: userIds },
        postId: { $regex: '^99999999-9999-4999-8999-' },
      });
    }

    // Load real friends from user_social_service.friendships
    const realFriendRows = await userSocialPg.query<{
      user_id: string;
      friend_id: string;
    }>(
      `SELECT user_id, friend_id
       FROM friendships
       WHERE user_id = ANY($1::varchar[])`,
      [userIds],
    );
    const realFriendsMap = new Map<string, Set<string>>();
    for (const row of realFriendRows.rows) {
      let set = realFriendsMap.get(row.user_id);
      if (!set) {
        set = new Set<string>();
        realFriendsMap.set(row.user_id, set);
      }
      set.add(row.friend_id);
    }

    const visibleSortedByNewest = [...visibleSnapshots].sort(
      (a, b) => b.postCreatedAt.getTime() - a.postCreatedAt.getTime(),
    );

    const feedItemDocs: Array<{
      userId: string;
      eventType: 'POST';
      snapshotId: string;
      postId: string;
      refId: string;
      emotionLabel: string;
      createdAt: Date;
      updatedAt: Date;
    }> = [];

    for (let u = 0; u < userIds.length; u++) {
      const userId = userIds[u];
      const friendSet = realFriendsMap.get(userId) || new Set<string>();
      const friendPosts = visibleSortedByNewest.filter(
        (snap) => friendSet.has(snap.userId) && snap.userId !== userId,
      );
      const selected: typeof visibleSnapshots = [];
      const seenPostIds = new Set<string>();

      for (const snap of friendPosts) {
        if (selected.length >= effectiveFeedItemsPerUser) break;
        selected.push(snap);
        seenPostIds.add(snap.postId);
      }

      if (selected.length < effectiveFeedItemsPerUser) {
        for (const snap of visibleSortedByNewest) {
          if (selected.length >= effectiveFeedItemsPerUser) break;
          if (seenPostIds.has(snap.postId)) continue;
          selected.push(snap);
          seenPostIds.add(snap.postId);
        }
      }

      selected.forEach((snap) => {
        const itemCreatedAt = snap.postCreatedAt;
        const realSnapshotId =
          snapshotMap.get(snap.postId)?.toHexString() || snap._id.toHexString();
        feedItemDocs.push({
          userId,
          eventType: 'POST',
          snapshotId: realSnapshotId,
          postId: snap.postId,
          refId: snap.postId,
          emotionLabel: snap.emotionFeature?.label || 'neutral',
          createdAt: itemCreatedAt,
          updatedAt: itemCreatedAt,
        });
      });
    }

    for (const chunk of chunkArray(feedItemDocs, 1000)) {
      await feedItemCol.insertMany(chunk, { ordered: false });
    }
    console.log(
      `Inserted ${feedItemDocs.length} personal feed_items (prioritizing real friends).`,
    );

    // 4.5 Sync profiles.post_count & profiles.friend_count in user-social-service
    console.log('\nSyncing profiles.post_count and profiles.friend_count...');
    const actualPostCounts = await feedPg.query<{
      user_id: string;
      cnt: number;
    }>(
      `SELECT user_id, COUNT(*)::int AS cnt
       FROM posts
       WHERE is_deleted = false
       GROUP BY user_id`,
    );

    await userSocialPg.query('BEGIN');
    try {
      await userSocialPg.query(`UPDATE profiles SET post_count = 0`);
      for (const chunk of chunkArray(actualPostCounts.rows, 200)) {
        for (const row of chunk) {
          await userSocialPg.query(
            `UPDATE profiles SET post_count = $1 WHERE user_id = $2::varchar`,
            [row.cnt, row.user_id],
          );
        }
      }
      await userSocialPg.query(`
        UPDATE profiles p
        SET friend_count = (
          SELECT COUNT(*)::int
          FROM friendships f
          WHERE f.user_id = p.user_id
        )
      `);
      await userSocialPg.query('COMMIT');
    } catch (syncErr) {
      await userSocialPg.query('ROLLBACK');
      throw syncErr;
    }
    const deletedProfileCache = await deleteRedisKeysByPattern(redis, 'profile:*');
    console.log(
      `Synced post_count (${actualPostCounts.rows.length} authors) & friend_count across profiles (cleared ${deletedProfileCache} profile cache keys).`,
    );

    // 5. Emotion Profiles & Snapshots for generated users
    console.log('\nSeeding emotion profiles & snapshots for generated users...');
    const normalLimit = Math.floor(userIds.length * 0.7);
    const stressLimit = Math.floor(userIds.length * 0.9);
    const redisEmotionPipeline = redis.pipeline();

    const profileBulkOps: Parameters<typeof emotionProfileCol.bulkWrite>[0][number][] = [];
    const snapshotBulkOps: Parameters<typeof emotionSnapshotCol.bulkWrite>[0][number][] = [];

    for (let i = 0; i < userIds.length; i++) {
      const userId = userIds[i];
      let negativity: number;
      let emotionVectorEMA: Record<string, number>;
      let negativeRatio: number;
      let volatility: number;
      let riskScore: number;

      if (i < normalLimit) {
        negativity = Number((0.12 + (i % 15) * 0.01).toFixed(2));
        emotionVectorEMA = {
          joy: 0.4,
          sadness: 0.08,
          neutral: 0.35,
          anger: 0.04,
          fear: 0.05,
          surprise: 0.05,
          disgust: 0.03,
        };
        negativeRatio = 0.15;
        volatility = 0.18;
        riskScore = 0.1;
      } else if (i < stressLimit) {
        negativity = Number((0.52 + (i % 18) * 0.01).toFixed(2));
        emotionVectorEMA = {
          joy: 0.15,
          sadness: 0.42,
          neutral: 0.23,
          anger: 0.08,
          fear: 0.07,
          surprise: 0.03,
          disgust: 0.02,
        };
        negativeRatio = 0.5;
        volatility = 0.4;
        riskScore = 0.45;
      } else {
        negativity = Number((0.85 + (i % 10) * 0.014).toFixed(2));
        emotionVectorEMA = {
          joy: 0.05,
          sadness: 0.72,
          neutral: 0.1,
          anger: 0.05,
          fear: 0.05,
          surprise: 0.02,
          disgust: 0.01,
        };
        negativeRatio = 0.85;
        volatility = 0.65;
        riskScore = 0.85;
      }

      profileBulkOps.push({
        updateOne: {
          filter: { userId },
          update: {
            $set: {
              recentNegativityScore: negativity,
              emotionVectorEMA,
              emotionMomentum: i >= normalLimit ? 0.15 : -0.1,
              consecutiveNegativeDays:
                i >= stressLimit ? 4 : i >= normalLimit ? 1 : 0,
              lastInteractionTime: new Date(now),
              updatedAt: new Date(now),
            },
            $setOnInsert: {
              userId,
              createdAt: new Date(now - 7 * 86400 * 1000),
            },
          },
          upsert: true,
        },
      });

      for (const window of ['1d', '7d'] as const) {
        snapshotBulkOps.push({
          updateOne: {
            filter: { userId, window },
            update: {
              $set: {
                negativeRatio,
                emotionVolatility: volatility,
                riskScore,
                trend: i >= normalLimit ? 0.2 : -0.1,
                baselineNegativeRatio: 0.15,
                emotionDistribution: emotionVectorEMA,
                updatedAt: new Date(now),
              },
              $setOnInsert: {
                userId,
                window,
                createdAt: new Date(now),
              },
            },
            upsert: true,
          },
        });
      }

      redisEmotionPipeline.setex(
        `cache:emotion:features:${userId}`,
        86400,
        JSON.stringify({
          userEmotionPreference: emotionVectorEMA,
          last24hEmotionDistribution: emotionVectorEMA,
          negativeRatio7d: negativeRatio,
          emotionVolatility7d: volatility,
          riskScore,
          recentNegativityScore: negativity,
          emotionMomentum: i >= normalLimit ? 0.15 : -0.1,
        }),
      );
    }

    if (profileBulkOps.length > 0) {
      await emotionProfileCol.bulkWrite(profileBulkOps, { ordered: false });
    }
    if (snapshotBulkOps.length > 0) {
      await emotionSnapshotCol.bulkWrite(snapshotBulkOps, { ordered: false });
    }
    await redisEmotionPipeline.exec();
    console.log(`Upserted emotion profiles & snapshots for ${userIds.length} users.`);

    // 6. Seed Music Features in search-recommendation-service PostgreSQL
    if (fs.existsSync(MUSIC_DATA_PATH)) {
      console.log(`\nSeeding music features from ${MUSIC_DATA_PATH}...`);
      const rawMusic = JSON.parse(
        fs.readFileSync(MUSIC_DATA_PATH, 'utf-8').replace(/^\uFEFF/, ''),
      ) as Array<{
        url: string;
        coverUrl: string;
        title: string;
        artist: string;
        genre: string;
        valence: number;
        arousal: number;
      }>;

      await searchRecPg.query('DELETE FROM music_features WHERE true;');

      for (let i = 0; i < rawMusic.length; i++) {
        const m = rawMusic[i];
        const uniqueId = `${i + 1}`.padStart(6, '0');
        await searchRecPg.query(
          `INSERT INTO music_features (audio, "coverImage", artist, title, genre, valence, arousal)
           VALUES ($1::jsonb, $2::jsonb, $3::varchar, $4::varchar, $5::music_features_genre_enum, $6::float8, $7::float8)`,
          [
            JSON.stringify({
              url: m.url,
              publicId: `music-features/audio-${uniqueId}`,
            }),
            JSON.stringify({
              type: 'IMAGE',
              url: m.coverUrl,
              publicId: `music-features/cover-${uniqueId}`,
            }),
            m.artist,
            m.title,
            m.genre.toLowerCase(),
            m.valence,
            m.arousal,
          ],
        );
      }
      console.log(`Seeded ${rawMusic.length} music tracks into music_features.`);
    }

    // 7. Index posts & users into Elasticsearch
    console.log(
      `\nIndexing ${visibleSnapshots.length} posts and active users into Elasticsearch at ${esNode}...`,
    );

    const ensureElasticIndex = async (
      indexName: string,
      mappings: Record<string, any>,
      recreate = false,
    ) => {
      const exists = await elasticClient.indices.exists({ index: indexName });
      if (exists && recreate) {
        await elasticClient.indices.delete({ index: indexName });
      }
      if (!exists || recreate) {
        await elasticClient.indices.create({
          index: indexName,
          mappings,
        });
      }
    };

    const bulkIndexElastic = async <T extends { id: string }>(
      indexName: string,
      documents: T[],
    ) => {
      for (const chunk of chunkArray(documents, 250)) {
        const operations = chunk.flatMap((document) => [
          { index: { _index: indexName, _id: document.id } },
          document,
        ]);

        const result = await elasticClient.bulk({
          operations,
          refresh: true,
        });

        if (result.errors) {
          const failedItems = result.items.filter((item) => {
            const actionType = Object.keys(item)[0] as keyof typeof item;
            return Boolean(item[actionType]?.error);
          });
          throw new Error(
            `Bulk index failed for ${indexName} with ${failedItems.length} document(s)`,
          );
        }
      }
    };

    await ensureElasticIndex(
      POST_INDEX,
      PostMapping.mappings as Record<string, any>,
      reset,
    );
    await bulkIndexElastic(
      POST_INDEX,
      visibleSnapshots.map((snap) => ({
        id: snap.postId,
        userId: snap.userId,
        groupId: null,
        content: snap.content,
        mainEmotion: (snap.emotionFeature.label || 'neutral').toUpperCase(),
        createdAt: snap.postCreatedAt,
      })),
    );
    console.log(`Indexed ${visibleSnapshots.length} posts into Elasticsearch [${POST_INDEX}].`);

    const userRows = await userSocialPg.query<{
      id: string;
      email: string;
      first_name: string | null;
      last_name: string | null;
      avatar_url: string | null;
      bio: string | null;
      created_at: Date;
    }>(`
      SELECT
        u.id,
        u.email,
        p.first_name,
        p.last_name,
        p.avatar_url,
        p.bio,
        u.created_at
      FROM users u
      LEFT JOIN profiles p ON p.user_id = u.id
      WHERE u.deleted_at IS NULL
        AND u.is_active = true
        AND u.user_status = 'ACTIVE'
      ORDER BY u.created_at ASC, u.id ASC
    `);

    const userElasticDocs = userRows.rows.map((row) => {
      const firstName = row.first_name?.trim() || null;
      const lastName = row.last_name?.trim() || null;
      const fullName =
        [firstName, lastName].filter(Boolean).join(' ') || row.email;

      return {
        id: row.id,
        email: row.email,
        firstName,
        lastName,
        fullName,
        avatarUrl: row.avatar_url,
        bio: row.bio,
        createdAt: row.created_at,
      };
    });

    await ensureElasticIndex(
      USER_INDEX,
      UserIndexMapping.mappings as unknown as Record<string, any>,
    );
    await bulkIndexElastic(USER_INDEX, userElasticDocs);
    console.log(`Indexed ${userElasticDocs.length} users into Elasticsearch [${USER_INDEX}].`);

    console.log('\n================================================================');
    console.log('  SEED PRODUCTION FEED HOAN TAT!');
    console.log(`  - ${snapshotDocs.length} Posts with moderation records (${visibleSnapshots.length} visible)`);
    console.log(`  - ${userElasticDocs.length} Users indexed in Elasticsearch [${USER_INDEX}]`);
    console.log(`  - ${feedItemDocs.length} Personal Feed Items (${userIds.length} generated users)`);
    console.log(`  - ${userIds.length} Emotion Profiles & Snapshots`);
    console.log('  - Music Features seeded in search_recommendation');
    console.log('================================================================');
  } finally {
    await feedConn.close();
    await emotionConn.close();
    await redis.quit();
    await feedPg.end().catch(() => {});
    await userSocialPg.end().catch(() => {});
    await searchRecPg.end().catch(() => {});
    await elasticClient.close().catch(() => {});
  }
}

main().catch((err) => {
  console.error('[seed-prod-feed] Seed failed:', err);
  process.exit(1);
});
