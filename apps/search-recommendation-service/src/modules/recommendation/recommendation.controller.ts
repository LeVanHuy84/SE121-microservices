import { TcpMessagePattern } from '@repo/common';
import { Controller, Logger } from '@nestjs/common';
import { Payload } from '@nestjs/microservices';
import { QueryService } from './services/query.service';
import { QueryCacheService } from './services/query-cache.service';
import { GroupRecommendationService } from './services/group-recommendation.service';

@Controller()
export class RecommendationController {
  private readonly logger = new Logger(RecommendationController.name);

  constructor(
    private readonly queryService: QueryService,
    private readonly cacheService: QueryCacheService,
    private readonly groupRecommendationService: GroupRecommendationService,
  ) {}

  @TcpMessagePattern('query_recommendation_candidates')
  async queryCandidates(@Payload() payload: any) {
    this.logger.log(
      `Received query candidates request: viewerId=${payload?.viewerId}`,
    );
    try {
      const result = await this.queryService.query(payload);
      return {
        success: true,
        data: result,
      };
    } catch (err) {
      this.logger.error(
        `Failed to query candidates: ${err.message}`,
        err.stack,
      );
      return {
        success: false,
        error: err.message,
      };
    }
  }

  @TcpMessagePattern('query_group_recommendations')
  async queryGroupRecommendations(@Payload() payload: any) {
    this.logger.log(
      `Received query group recommendations request: viewerId=${payload?.viewerId}`,
    );
    try {
      const result =
        await this.groupRecommendationService.queryGroupRecommendations(
          payload,
        );
      return {
        success: true,
        data: result,
      };
    } catch (err: any) {
      this.logger.error(
        `Failed to query group recommendations: ${err.message}`,
        err.stack,
      );
      return {
        success: false,
        error: err.message,
      };
    }
  }

  @TcpMessagePattern('get_recommendation_cache_stats')
  async getCacheStats() {
    return {
      success: true,
      data: {
        backend: 'redis',
        available: true,
      },
    };
  }
}
