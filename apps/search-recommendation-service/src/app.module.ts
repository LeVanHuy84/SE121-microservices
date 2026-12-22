import { Inject, Module, OnModuleInit } from '@nestjs/common';
import * as path from 'path';
import { CommonHealthModule, registerHealthCheck } from '@repo/common';
import { Client as ElasticClient } from '@elastic/elasticsearch';
import { DataSource } from 'typeorm';
import { SearchModule } from './modules/search/search-all/search.module';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ELASTIC_CLIENT, ElasticsearchModule } from './elastic/elastic.module';
import { IndexerModule } from './modules/search/indexer/indexer.module';
import { ScheduleModule } from '@nestjs/schedule';
import { InitModule } from './modules/search/_init/init.module';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RedisModule } from '@nestjs-modules/ioredis';
import { KafkaConsumerModule } from './modules/search/consumer/kafka-consumer.module';

// Recommendation Port
import { RecommendationModule } from './modules/recommendation/recommendation.module';
import { ProfileEmbedding } from './modules/recommendation/entities/profile-embedding.entity';
import { RecommendationFriendship } from './modules/recommendation/entities/recommendation-friendship.entity';
import { RecommendationPendingRequest } from './modules/recommendation/entities/recommendation-pending-request.entity';
import { RecommendationBlock } from './modules/recommendation/entities/recommendation-block.entity';
import { RecommendationDismissal } from './modules/recommendation/entities/recommendation-dismissal.entity';
import { RecommendationGraphEventJournal } from './modules/recommendation/entities/recommendation-graph-event-journal.entity';
import { RecommendationPairFeature } from './modules/recommendation/entities/recommendation-pair-feature.entity';
import { RecommendationGlobalFallbackCandidate } from './modules/recommendation/entities/recommendation-global-fallback-candidate.entity';
import { RecommendationEmotionProfile } from './modules/recommendation/entities/recommendation-emotion-profile.entity';
import { GroupEmbedding } from './modules/recommendation/entities/group-embedding.entity';

// Music Port
import { MusicModule } from './modules/music/music.module';
import { MusicFeature } from './modules/music/entities/music-feature.entity';
import { PostgresProcessedEvent } from '@repo/common';

@Module({
  imports: [
    CommonHealthModule,
    ConfigModule.forRoot({
      isGlobal: true,
      expandVariables: true,
    }),
    RedisModule.forRoot({
      type: 'single',
      options: {
        host: process.env.REDIS_HOST || 'localhost',
        port: process.env.REDIS_PORT
          ? parseInt(process.env.REDIS_PORT, 10)
          : 6379,
      },
    }),
    ScheduleModule.forRoot(),
    ElasticsearchModule,
    SearchModule,
    IndexerModule,
    InitModule,
    KafkaConsumerModule,

    // Single Postgres DB connection for both recommendation & music using DATABASE_URL
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const url =
          config.get<string>('DATABASE_URL') ||
          process.env.DATABASE_URL ||
          'postgresql://postgres:postgres@localhost:5432/social_network';
        const hasSsl =
          url.includes('sslmode=require') ||
          config.get<string>('DATABASE_SSL') === 'true';
        return {
          type: 'postgres',
          url,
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
            MusicFeature,
            PostgresProcessedEvent,
          ],
          migrations: [path.resolve(__dirname, 'migrations/*{.ts,.js}')],
          migrationsRun: true,
          synchronize: config.get<string>('NODE_ENV') !== 'production',
          ssl: hasSsl ? { rejectUnauthorized: false } : false,
          extra: {
            max: config.get<number>('POSTGRES_POOL_MAX') || 10,
            min: 2,
            idleTimeoutMillis: 60_000,
            keepAlive: true,
            keepAliveInitialDelayMillis: 10_000,
            connectionTimeoutMillis: 5_000,
          },
        };
      },
    }),

    RecommendationModule,
    MusicModule,
  ],
  controllers: [],
  providers: [],
})
export class AppModule implements OnModuleInit {
  constructor(
    @Inject(ELASTIC_CLIENT) private readonly esClient: ElasticClient,
    private readonly dataSource: DataSource,
  ) {}

  onModuleInit(): void {
    registerHealthCheck('elasticsearch', async () => {
      const ok = await this.esClient.ping();
      return { ok: Boolean(ok) };
    });
    registerHealthCheck('postgres', async () => {
      await this.dataSource.query('SELECT 1');
      return { ok: true };
    });
  }
}
