import 'reflect-metadata';

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import Redis from 'ioredis';
import { DataSource } from 'typeorm';
import { MediaType, MusicGenre } from '@repo/dtos';

import { MusicFeature } from '../../apps/search-recommendation-service/src/modules/music/entities/music-feature.entity';
import {
  loadSeedEnvFile,
  loadServiceEnvFallback,
  resolveHostForRunner,
} from './seed-env';

type RawMusicFeature = {
  url: string;
  coverUrl: string;
  title: string;
  artist: string;
  genre: string;
  valence: number;
  arousal: number;
};

type MusicFeatureSeedRow = {
  audio: {
    url: string;
    publicId: string;
  };
  coverImage: {
    type: MediaType;
    url: string;
    publicId: string;
  };
  title: string;
  artist: string;
  genre: MusicGenre;
  valence: number;
  arousal: number;
};

const DATA_FILE = resolve(__dirname, '../data/music-feature.json');

function loadMusicDatabaseUrl(): { envFile: string; databaseUrl: string } {
  const seedEnv = loadSeedEnvFile();
  const seedUrl =
    seedEnv.env.SEARCH_REC_DATABASE_URL?.trim() ||
    seedEnv.env.DATABASE_URL?.trim() ||
    seedEnv.env.MUSIC_DATABASE_URL?.trim();

  if (seedUrl) {
    return {
      envFile: seedEnv.path ?? 'seed-data/.env.seed',
      databaseUrl: resolveHostForRunner(seedUrl, 'postgres'),
    };
  }

  const fallback = loadServiceEnvFallback('search-recommendation-service');
  const fallbackUrl =
    fallback.DATABASE_URL?.trim() || fallback.MUSIC_DATABASE_URL?.trim();

  if (fallbackUrl) {
    return {
      envFile: 'apps/search-recommendation-service/.env* (fallback)',
      databaseUrl: resolveHostForRunner(fallbackUrl, 'postgres'),
    };
  }

  throw new Error(
    'Unable to find SEARCH_REC_DATABASE_URL in seed-data/.env.seed (or DATABASE_URL/MUSIC_DATABASE_URL in apps/search-recommendation-service/.env*).',
  );
}

function loadRawMusicFeatures(): RawMusicFeature[] {
  const content = readFileSync(DATA_FILE, 'utf-8').replace(/^\uFEFF/, '');
  const parsed = JSON.parse(content) as unknown;

  if (!Array.isArray(parsed)) {
    throw new Error(
      'music-feature.json must contain an array of music features',
    );
  }

  return parsed as RawMusicFeature[];
}

function normalizeGenre(value: string): MusicGenre {
  if (!Object.values(MusicGenre).includes(value as MusicGenre)) {
    throw new Error(`Unsupported music genre: ${value}`);
  }

  return value as MusicGenre;
}

function chunkArray<T>(items: T[], size: number): T[][] {
  if (size <= 0) {
    throw new Error('Chunk size must be greater than 0');
  }

  const chunks: T[][] = [];

  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }

  return chunks;
}

function buildSeedRows(rawFeatures: RawMusicFeature[]): MusicFeatureSeedRow[] {
  return rawFeatures.map((item, index) => {
    const uniqueId = `${index + 1}`.padStart(6, '0');

    return {
      audio: {
        url: item.url,
        publicId: `music-features/audio-${uniqueId}`,
      },
      coverImage: {
        type: MediaType.IMAGE,
        url: item.coverUrl,
        publicId: `music-features/cover-${uniqueId}`,
      },
      title: item.title,
      artist: item.artist,
      genre: normalizeGenre(item.genre),
      valence: item.valence,
      arousal: item.arousal,
    };
  });
}

async function invalidateMusicCatalogCache(): Promise<void> {
  const seedEnv = loadSeedEnvFile();
  const fallback = loadServiceEnvFallback('search-recommendation-service');
  const rawHost =
    seedEnv.env.REDIS_HOST?.trim() ||
    fallback.REDIS_HOST?.trim() ||
    process.env.REDIS_HOST?.trim() ||
    '127.0.0.1';
  const rawPort =
    seedEnv.env.REDIS_PORT?.trim() ||
    fallback.REDIS_PORT?.trim() ||
    process.env.REDIS_PORT?.trim() ||
    '6379';
  const host = resolveHostForRunner(rawHost, 'redis');
  const port = Number(rawPort) || 6379;

  const redis = new Redis({
    host,
    port,
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    connectTimeout: 3000,
  });

  try {
    await redis.connect();
    const version = await redis.incr('music:catalog:version');
    console.log(
      `[SUCCESS] Invalidated music catalog cache (music:catalog:version -> ${version})`,
    );
  } catch (error) {
    console.warn(
      `[WARN] Could not invalidate Redis cache at ${host}:${port}:`,
      error instanceof Error ? error.message : error,
    );
  } finally {
    redis.disconnect();
  }
}

async function main(): Promise<void> {
  const { envFile, databaseUrl } = loadMusicDatabaseUrl();
  console.log(`[INFO] Loaded database configuration from ${envFile}`);

  const hasSsl =
    databaseUrl.includes('sslmode=require') ||
    process.env.DATABASE_SSL === 'true';

  const rawMusicFeatures = loadRawMusicFeatures();
  const seedRows = buildSeedRows(rawMusicFeatures);
  const dataSource = new DataSource({
    type: 'postgres',
    url: databaseUrl,
    entities: [MusicFeature],
    synchronize: true,
    ssl: hasSsl ? { rejectUnauthorized: false } : false,
  });

  await dataSource.initialize();

  try {
    const repo = dataSource.getRepository(MusicFeature);

    await repo.clear();

    for (const chunk of chunkArray(seedRows, 50)) {
      const entities = chunk.map((item) => repo.create(item));

      await repo.save(entities);
      console.log(`[SUCCESS] Inserted ${entities.length} music features`);
    }

    await invalidateMusicCatalogCache();
    console.log('Seeding done!');
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error: unknown) => {
  console.error('[ERROR] Seed error:', error);
  process.exitCode = 1;
});
