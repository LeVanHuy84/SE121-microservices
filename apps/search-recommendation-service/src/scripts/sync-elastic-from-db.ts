import { Client as ElasticClient } from '@elastic/elasticsearch';
import { Client as PgClient } from 'pg';
import {
  GROUP_INDEX,
  GroupIndexMapping,
} from '../modules/search/group/group.mapping';
import { POST_INDEX, PostMapping } from '../modules/search/post/post.mapping';
import {
  USER_INDEX,
  UserIndexMapping,
} from '../modules/search/user/user.mapping';

type UserRow = {
  id: string;
  email: string;
  first_name: string | null;
  last_name: string | null;
  avatar_url: string | null;
  bio: string | null;
  created_at: Date;
};

type GroupRow = {
  id: string;
  name: string;
  description: string | null;
  avatar: { url?: string } | null;
  owner: { avatarUrl?: string } | null;
  privacy: string;
  category: string;
  tags: string[] | null;
  members: number;
  created_at: Date;
};

type PostRow = {
  id: string;
  user_id: string;
  group_id: string | null;
  content: string;
  mainEmotion: string | null;
  created_at: Date;
};

function parsePositiveIntArg(flagName: string, fallback: number): number {
  const prefix = `--${flagName}=`;
  const arg = process.argv.find((item) => item.startsWith(prefix));
  if (!arg) {
    return fallback;
  }
  const parsed = Number(arg.slice(prefix.length));
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

function buildElasticClient(): ElasticClient {
  const node = process.env.ES_NODE?.trim();
  if (!node) {
    throw new Error('ES_NODE is required');
  }

  const username = process.env.ES_USER?.trim();
  const password = process.env.ES_PASS?.trim();

  return new ElasticClient({
    node,
    ...(username && password ? { auth: { username, password } } : {}),
  });
}

async function ensureIndex(
  elasticClient: ElasticClient,
  indexName: string,
  mappings: Record<string, unknown>,
): Promise<void> {
  const exists = await elasticClient.indices.exists({ index: indexName });
  if (!exists) {
    await elasticClient.indices.create({
      index: indexName,
      mappings: mappings as Record<string, any>,
    });
    console.log(`[es-sync] Created index "${indexName}".`);
  }
}

async function shouldSeedIndex(
  elasticClient: ElasticClient,
  indexName: string,
  force: boolean,
): Promise<boolean> {
  if (force) {
    return true;
  }

  const countRes = await elasticClient.count({ index: indexName });
  if (countRes.count > 0) {
    console.log(
      `[es-sync] Index "${indexName}" already has ${countRes.count} document(s). Skipping.`,
    );
    return false;
  }

  return true;
}

async function bulkIndexBatch<T extends { id: string }>(
  elasticClient: ElasticClient,
  indexName: string,
  documents: T[],
): Promise<void> {
  if (documents.length === 0) {
    return;
  }

  const operations = documents.flatMap((document) => [
    { index: { _index: indexName, _id: document.id } },
    document,
  ]);

  const result = await elasticClient.bulk({
    operations,
    refresh: false,
  });

  if (!result.errors) {
    return;
  }

  const failedItems = result.items.filter((item) => {
    const actionType = Object.keys(item)[0] as keyof typeof item;
    return Boolean(item[actionType]?.error);
  });

  throw new Error(
    `Bulk index failed for "${indexName}" with ${failedItems.length} document(s)`,
  );
}

async function syncUsers(
  elasticClient: ElasticClient,
  pgClient: PgClient,
  batchSize: number,
  force: boolean,
): Promise<void> {
  await ensureIndex(
    elasticClient,
    USER_INDEX,
    UserIndexMapping.mappings as unknown as Record<string, unknown>,
  );

  if (!(await shouldSeedIndex(elasticClient, USER_INDEX, force))) {
    return;
  }

  let offset = 0;
  let total = 0;

  while (true) {
    const res = await pgClient.query<UserRow>(
      `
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
        LIMIT $1 OFFSET $2
      `,
      [batchSize, offset],
    );

    if (res.rows.length === 0) {
      break;
    }

    const docs = res.rows.map((row) => {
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

    await bulkIndexBatch(elasticClient, USER_INDEX, docs);
    total += docs.length;
    offset += res.rows.length;
  }

  await elasticClient.indices.refresh({ index: USER_INDEX });
  console.log(`[es-sync] Synced ${total} user(s) into "${USER_INDEX}".`);
}

async function syncGroups(
  elasticClient: ElasticClient,
  pgClient: PgClient,
  batchSize: number,
  force: boolean,
): Promise<void> {
  await ensureIndex(
    elasticClient,
    GROUP_INDEX,
    GroupIndexMapping.mappings as unknown as Record<string, unknown>,
  );

  if (!(await shouldSeedIndex(elasticClient, GROUP_INDEX, force))) {
    return;
  }

  let offset = 0;
  let total = 0;

  while (true) {
    const res = await pgClient.query<GroupRow>(
      `
        SELECT
          id,
          name,
          description,
          avatar,
          owner,
          privacy,
          category,
          tags,
          members,
          created_at
        FROM groups
        WHERE status = 'ACTIVE'
        ORDER BY created_at ASC, id ASC
        LIMIT $1 OFFSET $2
      `,
      [batchSize, offset],
    );

    if (res.rows.length === 0) {
      break;
    }

    const docs = res.rows.map((row) => ({
      id: row.id,
      name: row.name,
      description: row.description ?? null,
      avatarUrl: row.avatar?.url ?? row.owner?.avatarUrl ?? null,
      privacy: row.privacy,
      category: row.category,
      tags: Array.isArray(row.tags) ? row.tags : [],
      members: Number(row.members ?? 0),
      createdAt: row.created_at,
    }));

    await bulkIndexBatch(elasticClient, GROUP_INDEX, docs);
    total += docs.length;
    offset += res.rows.length;
  }

  await elasticClient.indices.refresh({ index: GROUP_INDEX });
  console.log(`[es-sync] Synced ${total} group(s) into "${GROUP_INDEX}".`);
}

async function syncPosts(
  elasticClient: ElasticClient,
  pgClient: PgClient,
  batchSize: number,
  force: boolean,
): Promise<void> {
  await ensureIndex(
    elasticClient,
    POST_INDEX,
    PostMapping.mappings as unknown as Record<string, unknown>,
  );

  if (!(await shouldSeedIndex(elasticClient, POST_INDEX, force))) {
    return;
  }

  let offset = 0;
  let total = 0;

  while (true) {
    const res = await pgClient.query<PostRow>(
      `
        SELECT
          id,
          user_id,
          group_id,
          content,
          "mainEmotion",
          created_at
        FROM posts
        WHERE is_deleted = false
          AND (moderation_action IS NULL OR moderation_action != 'HARD_BLOCK')
        ORDER BY created_at ASC, id ASC
        LIMIT $1 OFFSET $2
      `,
      [batchSize, offset],
    );

    if (res.rows.length === 0) {
      break;
    }

    const docs = res.rows.map((row) => ({
      id: row.id,
      userId: row.user_id,
      groupId: row.group_id ?? null,
      content: row.content,
      mainEmotion: row.mainEmotion
        ? String(row.mainEmotion).toUpperCase()
        : null,
      createdAt: row.created_at,
    }));

    await bulkIndexBatch(elasticClient, POST_INDEX, docs);
    total += docs.length;
    offset += res.rows.length;
  }

  await elasticClient.indices.refresh({ index: POST_INDEX });
  console.log(`[es-sync] Synced ${total} post(s) into "${POST_INDEX}".`);
}

async function main(): Promise<void> {
  const force =
    process.argv.includes('--force') || process.env.ES_SYNC_FORCE === 'true';
  const batchSize = parsePositiveIntArg('batch-size', 500);

  const userSocialDbUrl =
    process.env.USER_SOCIAL_DATABASE_URL?.trim() ||
    process.env.DATABASE_URL?.trim();
  const contentFeedDbUrl =
    process.env.CONTENT_FEED_POSTGRES_URL?.trim() ||
    process.env.POSTGRES_URL?.trim();

  const elasticClient = buildElasticClient();

  try {
    await elasticClient.ping();
    console.log(
      `[es-sync] Connected to Elasticsearch (force=${force}, batchSize=${batchSize}).`,
    );

    if (userSocialDbUrl) {
      const userSocialPg = new PgClient({ connectionString: userSocialDbUrl });
      await userSocialPg.connect();
      try {
        await syncUsers(elasticClient, userSocialPg, batchSize, force);
        await syncGroups(elasticClient, userSocialPg, batchSize, force);
      } finally {
        await userSocialPg.end();
      }
    } else {
      console.warn(
        '[es-sync] Skipping users & groups sync: DATABASE_URL / USER_SOCIAL_DATABASE_URL is not set.',
      );
    }

    if (contentFeedDbUrl) {
      const contentFeedPg = new PgClient({
        connectionString: contentFeedDbUrl,
      });
      await contentFeedPg.connect();
      try {
        await syncPosts(elasticClient, contentFeedPg, batchSize, force);
      } finally {
        await contentFeedPg.end();
      }
    } else {
      console.warn(
        '[es-sync] Skipping posts sync: POSTGRES_URL / CONTENT_FEED_POSTGRES_URL is not set.',
      );
    }

    console.log('[es-sync] Elasticsearch sync completed.');
  } finally {
    await elasticClient.close();
  }
}

void main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[es-sync] Failed: ${message}`);
  process.exitCode = 1;
});
