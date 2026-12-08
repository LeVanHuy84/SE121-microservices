import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { GroupRecommendationService } from './group-recommendation.service';
import { GroupEmbedding } from '../entities/group-embedding.entity';
import { EmbeddingService } from './embedding.service';
import { RecommendationStateRepository } from './recommendation-state.repository';

describe('GroupRecommendationService', () => {
  let service: GroupRecommendationService;
  let groupEmbeddingRepo: {
    create: jest.Mock;
    save: jest.Mock;
    query: jest.Mock;
    findOneBy: jest.Mock;
    update: jest.Mock;
    delete: jest.Mock;
  };
  let stateRepository: {
    getProfileEmbedding: jest.Mock;
    getEmotionProfiles: jest.Mock;
  };

  beforeEach(async () => {
    groupEmbeddingRepo = {
      create: jest.fn((x) => x),
      save: jest.fn().mockResolvedValue(undefined),
      query: jest.fn().mockResolvedValue([]),
      findOneBy: jest.fn().mockResolvedValue(null),
      update: jest.fn().mockResolvedValue(undefined),
      delete: jest.fn().mockResolvedValue(undefined),
    };
    stateRepository = {
      getProfileEmbedding: jest.fn().mockResolvedValue(null),
      getEmotionProfiles: jest.fn().mockResolvedValue({}),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GroupRecommendationService,
        {
          provide: getRepositoryToken(GroupEmbedding),
          useValue: groupEmbeddingRepo,
        },
        {
          provide: EmbeddingService,
          useValue: {
            isReady: jest.fn().mockReturnValue(false),
            formatCandidateText: jest.fn((t) => t),
            generateEmbedding: jest.fn().mockResolvedValue([]),
          },
        },
        {
          provide: RecommendationStateRepository,
          useValue: stateRepository,
        },
      ],
    }).compile();

    service = module.get<GroupRecommendationService>(
      GroupRecommendationService,
    );
  });

  it('should build semantic group text with category and tags', () => {
    const text = service.buildSemanticGroupText({
      name: 'Góc An Yên',
      category: 'MINDFULNESS',
      tags: ['thiền', 'thư giãn'],
      description: 'Chia sẻ phương pháp hít thở và cân bằng cảm xúc',
    });

    expect(text).toContain('group: Góc An Yên');
    expect(text).toContain('category: MINDFULNESS');
    expect(text).toContain('tags: thiền, thư giãn');
    expect(text).toContain('description: Chia sẻ phương pháp');
  });

  it('should prioritize semantic interest and friends when viewer is normal', async () => {
    stateRepository.getProfileEmbedding.mockResolvedValueOnce({
      queryEmbedding: [0.1, 0.2],
    });
    stateRepository.getEmotionProfiles.mockResolvedValueOnce({
      u1: { recentNegativityScore: 0.1, riskScore: 0.1, updatedAt: new Date() },
    });
    groupEmbeddingRepo.query.mockResolvedValueOnce([
      {
        groupId: 'g-tech',
        name: 'UIT AI & Coding',
        category: 'TECHNOLOGY',
        tags: ['ai', 'lập trình'],
        members: 120,
        semanticGroupText: 'group: UIT AI & Coding',
        retrievalScore: 0.9,
      },
      {
        groupId: 'g-other',
        name: 'Nhóm Khác',
        category: 'OTHER',
        tags: [],
        members: 10,
        semanticGroupText: 'group: Nhóm Khác',
        retrievalScore: 0.3,
      },
    ]);

    const res = await service.queryGroupRecommendations({
      viewerId: 'u1',
      limit: 5,
      friendGroupCounts: { 'g-tech': 3 },
    });

    expect(res.candidates).toHaveLength(2);
    expect(res.candidates[0].groupId).toBe('g-tech');
    expect(res.candidates[0].reasonCodes).toContain('semantic_interest_match');
    expect(res.candidates[0].reasonCodes).toContain('friend_in_group');
  });

  it('should boost supportive mental health groups when viewer distress is high', async () => {
    stateRepository.getProfileEmbedding.mockResolvedValueOnce({
      queryEmbedding: [0.1, 0.2],
    });
    stateRepository.getEmotionProfiles.mockResolvedValueOnce({
      u1: { recentNegativityScore: 0.7, riskScore: 0.6, updatedAt: new Date() },
    });
    groupEmbeddingRepo.query.mockResolvedValueOnce([
      {
        groupId: 'g-game',
        name: 'Gaming Arena',
        category: 'GAMING',
        tags: ['esport'],
        members: 50,
        semanticGroupText: 'group: Gaming Arena',
        retrievalScore: 0.65,
      },
      {
        groupId: 'g-support',
        name: 'Trạm Lắng Nghe & Chữa Lành',
        category: 'MENTAL_SUPPORT',
        tags: ['tâm lý', 'chia sẻ', 'chữa lành'],
        members: 40,
        semanticGroupText: 'group: Trạm Lắng Nghe',
        retrievalScore: 0.6,
      },
    ]);

    const res = await service.queryGroupRecommendations({
      viewerId: 'u1',
      limit: 5,
    });

    expect(res.distress).toBeGreaterThanOrEqual(0.45);
    expect(res.candidates[0].groupId).toBe('g-support');
    expect(res.candidates[0].reasonCodes).toContain('emotion_supportive_group');
  });
});
