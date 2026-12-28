import { Injectable } from '@nestjs/common';
import { RecommendationStateRepository } from './recommendation-state.repository';

export interface RetrievalBatch {
  source: string;
  candidates: any[];
  hasNext: boolean;
  scoreVersion: string;
}

export interface ViewerEmbeddingInput {
  embedding?: number[] | null;
  queryEmbedding?: number[] | null;
}

@Injectable()
export class CandidateRetrievalService {
  constructor(private readonly repository: RecommendationStateRepository) {}

  async getSemanticOnlineBatch(
    viewerId: string,
    offset: number,
    size: number,
    viewerProfile?: ViewerEmbeddingInput | null,
  ): Promise<RetrievalBatch> {
    const safeOffset = Math.max(0, offset);
    const safeSize = Math.max(1, size);
    const requestLimit = safeOffset + safeSize + 1;

    const rows = await this.repository.searchSemanticCandidates(
      viewerId,
      viewerProfile?.embedding || [],
      requestLimit,
      requestLimit,
      viewerProfile?.queryEmbedding || null,
    );
    const pageRows = rows.slice(safeOffset, safeOffset + safeSize + 1);

    return {
      source: 'semantic_online',
      candidates: pageRows.slice(0, safeSize).map((row) => ({
        candidateId: String(row.candidateId),
        candidateProfileText: row.candidateProfileText,
        retrievalScore: Number(row.retrievalScore || 0.0),
        ...(typeof row.modelCosSim === 'number'
          ? { modelCosSim: row.modelCosSim }
          : {}),
        ...(Array.isArray(row.embedding) ? { embedding: row.embedding } : {}),
        source: 'semantic_online',
      })),
      hasNext: pageRows.length > safeSize,
      scoreVersion: 'recommendation-query-pipeline-v2',
    };
  }

  async filterGraphProjection(
    viewerId: string,
    candidates: any[],
  ): Promise<any[]> {
    if (candidates.length === 0) return [];
    const excludedIds = await this.repository.getGraphExcludedCandidateIds(
      viewerId,
      candidates.map((c) => String(c.candidateId)),
    );

    return candidates.filter((c) => !excludedIds.has(String(c.candidateId)));
  }
}
