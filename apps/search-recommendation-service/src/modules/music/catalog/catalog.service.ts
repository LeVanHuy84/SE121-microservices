import { InjectRedis } from '@nestjs-modules/ioredis';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { RpcException } from '@nestjs/microservices';
import Redis from 'ioredis';
import { MusicFeature } from '../entities/music-feature.entity';
import { ILike, Repository } from 'typeorm';
import { plainToInstance } from 'class-transformer';
import {
  CreateMusicFeatureDTO,
  InternalMusicQueryDto,
  MusicFeatureQueryDTO,
  MusicFeatureResponse,
  PageResponse,
  UpdateMusicFeatureDTO,
} from '@repo/dtos';

const CATALOG_CACHE_VERSION_KEY = 'music:catalog:version';
const CATALOG_CACHE_TTL_SECONDS = 900; // 15 minutes (aligned with emotion signal cache)
const SLOW_QUERY_WARN_MS = 200;

@Injectable()
export class CatalogService {
  private readonly logger = new Logger(CatalogService.name);

  constructor(
    @InjectRepository(MusicFeature)
    private readonly musicFeatureRepo: Repository<MusicFeature>,
    @Optional()
    @InjectRedis()
    private readonly redis?: Redis,
  ) {}

  async createMusicFeature(
    dto: CreateMusicFeatureDTO,
  ): Promise<MusicFeatureResponse> {
    const musicFeature = this.musicFeatureRepo.create(dto);
    await this.musicFeatureRepo.save(musicFeature);
    await this.invalidateCatalogCache();

    return plainToInstance(MusicFeatureResponse, musicFeature);
  }

  async updateMusicFeature(
    id: string,
    dto: UpdateMusicFeatureDTO,
  ): Promise<MusicFeatureResponse> {
    const musicFeature = await this.musicFeatureRepo.findOneBy({ id });
    if (!musicFeature) {
      throw new RpcException({
        statusCode: 404,
        message: 'Music track not found',
      });
    }

    Object.assign(musicFeature, dto);
    await this.musicFeatureRepo.save(musicFeature);
    await this.invalidateCatalogCache();
    return plainToInstance(MusicFeatureResponse, musicFeature);
  }

  async getMusicFeature(id: string): Promise<MusicFeatureResponse> {
    const musicFeature = await this.musicFeatureRepo.findOneBy({ id });
    if (!musicFeature) {
      throw new RpcException({
        statusCode: 404,
        message: 'Music track not found',
      });
    }
    return plainToInstance(MusicFeatureResponse, musicFeature);
  }

  async deleteMusicFeature(id: string) {
    const musicFeature = await this.musicFeatureRepo.findOneBy({ id });
    if (!musicFeature) {
      throw new RpcException({
        statusCode: 404,
        message: 'Music track not found',
      });
    }

    await this.musicFeatureRepo.delete({ id });
    await this.invalidateCatalogCache();
    return true;
  }

  async getMusicFeatures(
    query: MusicFeatureQueryDTO,
  ): Promise<PageResponse<MusicFeatureResponse>> {
    const { search, genre, page = 1, limit = 10 } = query;
    const cacheKey = await this.buildListCacheKey(search, genre, page, limit);
    const cached =
      await this.getCached<PageResponse<MusicFeatureResponse>>(cacheKey);
    if (cached) {
      return cached;
    }

    const startedAt = Date.now();
    const [features, total] = await this.musicFeatureRepo.findAndCount({
      where: {
        ...(search && {
          OR: [
            { title: ILike(`%${search}%`) },
            { artist: ILike(`%${search}%`) },
          ],
        }),
        ...(genre && { genre }),
      },
      skip: (page - 1) * limit,
      take: limit,
      order: { createdAt: 'DESC' },
    });
    const elapsedMs = Date.now() - startedAt;
    if (elapsedMs >= SLOW_QUERY_WARN_MS) {
      this.logger.warn(
        `Slow music list query: dbMs=${elapsedMs} total=${total} page=${page} limit=${limit}`,
      );
    }

    const response = new PageResponse(
      features.map((feature) => plainToInstance(MusicFeatureResponse, feature)),
      total,
      page,
      limit,
    );
    await this.setCached(cacheKey, response);
    return response;
  }

  async queryForRecommendation(
    dto: InternalMusicQueryDto,
  ): Promise<[MusicFeatureResponse[], number]> {
    const limit = dto.limit ?? 50;
    const offset = dto.offset ?? 0;

    const cacheKey = await this.buildRecommendationCacheKey(dto, limit, offset);
    const cached =
      await this.getCached<[MusicFeatureResponse[], number]>(cacheKey);
    if (cached) {
      return cached;
    }

    const startedAt = Date.now();
    const queryBuilder = this.musicFeatureRepo
      .createQueryBuilder('musicFeature')
      .select([
        'musicFeature.id',
        'musicFeature.audio',
        'musicFeature.coverImage',
        'musicFeature.artist',
        'musicFeature.title',
        'musicFeature.genre',
        'musicFeature.valence',
        'musicFeature.arousal',
        'musicFeature.createdAt',
      ])
      .take(limit)
      .skip(offset);

    // FILTER
    if (dto.valenceMin !== undefined) {
      queryBuilder.andWhere('musicFeature.valence >= :valenceMin', {
        valenceMin: dto.valenceMin,
      });
    }

    if (dto.valenceMax !== undefined) {
      queryBuilder.andWhere('musicFeature.valence <= :valenceMax', {
        valenceMax: dto.valenceMax,
      });
    }

    if (dto.arousalMin !== undefined) {
      queryBuilder.andWhere('musicFeature.arousal >= :arousalMin', {
        arousalMin: dto.arousalMin,
      });
    }

    if (dto.arousalMax !== undefined) {
      queryBuilder.andWhere('musicFeature.arousal <= :arousalMax', {
        arousalMax: dto.arousalMax,
      });
    }

    // SORT (deterministic tie-break instead of SQL RANDOM() so results are cacheable and cheaper to sort)
    if (dto.sortByDistanceTo) {
      const wV = dto.sortByDistanceTo.weightValence ?? 0.5;
      const wA = dto.sortByDistanceTo.weightArousal ?? 0.5;

      queryBuilder.orderBy(
        `
      (${wV} * POWER(musicFeature.valence - :v, 2)) +
      (${wA} * POWER(musicFeature.arousal - :a, 2))
      `,
        'ASC',
      );

      queryBuilder.addOrderBy('musicFeature.createdAt', 'DESC');

      queryBuilder.setParameters({
        v: dto.sortByDistanceTo.valence,
        a: dto.sortByDistanceTo.arousal,
      });
    } else {
      queryBuilder.orderBy('musicFeature.createdAt', 'DESC');
    }

    const [features, total] = await queryBuilder.getManyAndCount();
    const elapsedMs = Date.now() - startedAt;
    if (elapsedMs >= SLOW_QUERY_WARN_MS) {
      this.logger.warn(
        `Slow music recommendation query: dbMs=${elapsedMs} total=${total} rows=${features.length} limit=${limit} offset=${offset}`,
      );
    }

    const result: [MusicFeatureResponse[], number] = [
      features.map((f) => plainToInstance(MusicFeatureResponse, f)),
      total,
    ];
    await this.setCached(cacheKey, result);
    return result;
  }

  private async getCacheVersion(): Promise<string> {
    if (!this.redis) return '0';
    try {
      return (await this.redis.get(CATALOG_CACHE_VERSION_KEY)) || '0';
    } catch {
      return '0';
    }
  }

  private async invalidateCatalogCache(): Promise<void> {
    if (!this.redis) return;
    try {
      await this.redis.incr(CATALOG_CACHE_VERSION_KEY);
    } catch (error) {
      this.logger.warn(
        `Failed to bump music catalog cache version: ${(error as Error).message}`,
      );
    }
  }

  private async buildListCacheKey(
    search?: string,
    genre?: string,
    page = 1,
    limit = 10,
  ): Promise<string> {
    const version = await this.getCacheVersion();
    const normalizedSearch = (search || '').trim().toLowerCase();
    return `music:catalog:list:v${version}:${genre || 'all'}:${normalizedSearch}:${page}:${limit}`;
  }

  private async buildRecommendationCacheKey(
    dto: InternalMusicQueryDto,
    limit: number,
    offset: number,
  ): Promise<string> {
    const version = await this.getCacheVersion();
    const round = (val?: number) =>
      val === undefined ? 'none' : Number(val).toFixed(2);
    const sort = dto.sortByDistanceTo;
    return [
      `music:catalog:rec:v${version}`,
      round(dto.valenceMin),
      round(dto.valenceMax),
      round(dto.arousalMin),
      round(dto.arousalMax),
      round(sort?.valence),
      round(sort?.arousal),
      round(sort?.weightValence),
      round(sort?.weightArousal),
      offset,
      limit,
    ].join(':');
  }

  private async getCached<T>(key: string): Promise<T | null> {
    if (!this.redis) return null;
    try {
      const raw = await this.redis.get(key);
      if (!raw) return null;
      return JSON.parse(raw) as T;
    } catch (error) {
      this.logger.warn(
        `Failed to read music cache (${key}): ${(error as Error).message}`,
      );
      return null;
    }
  }

  private async setCached<T>(key: string, value: T): Promise<void> {
    if (!this.redis) return;
    try {
      await this.redis.setex(
        key,
        CATALOG_CACHE_TTL_SECONDS,
        JSON.stringify(value),
      );
    } catch (error) {
      this.logger.warn(
        `Failed to write music cache (${key}): ${(error as Error).message}`,
      );
    }
  }
}
