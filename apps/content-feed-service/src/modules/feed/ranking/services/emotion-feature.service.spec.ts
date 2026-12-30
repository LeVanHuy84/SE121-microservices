import { EmotionFeatureService } from "./emotion-feature.service";
import { EmotionRankingFeaturesDto } from "@repo/dtos";

describe("EmotionFeatureService - Mood Regulation & Safety", () => {
  let service: EmotionFeatureService;
  let mockRedis: any;
  let mockClient: any;

  beforeEach(() => {
    mockRedis = {
      get: jest.fn(),
      setex: jest.fn(),
      del: jest.fn(),
    };
    mockClient = {
      send: jest.fn(),
    };
    service = new EmotionFeatureService(mockRedis, mockClient);
  });

  describe("calcMoodRegulationScore", () => {
    it("should prioritize joy and neutral when user is normal (distress <= 0.3)", () => {
      const normalFeatures: EmotionRankingFeaturesDto = {
        userEmotionPreference: { joy: 0.5, neutral: 0.5 },
        last24hEmotionDistribution: { joy: 0.2, neutral: 0.2 },
        negativeRatio7d: 0.1,
        emotionVolatility7d: 0.1,
        riskScore: 0.1,
        recentNegativityScore: 0.1,
        emotionMomentum: 0.2,
      };

      const positivePost = { joy: 0.8, neutral: 0.2 };
      const score = service.calcMoodRegulationScore(
        normalFeatures,
        positivePost,
      );

      expect(score).toBeGreaterThan(0.4);
    });

    it("should prioritize Calming Bridge (neutral) over sadness and gentle joy when user is distressed", () => {
      const distressedFeatures: EmotionRankingFeaturesDto = {
        userEmotionPreference: { sadness: 0.8, neutral: 0.1 },
        last24hEmotionDistribution: { sadness: 0.7, neutral: 0.3 },
        negativeRatio7d: 0.7,
        emotionVolatility7d: 0.6,
        riskScore: 0.8,
        recentNegativityScore: 0.9,
        emotionMomentum: -0.3,
      };

      // Calming post with high neutral score (7-class PhoBERT canonical)
      const calmingPost = { neutral: 0.8 };
      const calmingScore = service.calcMoodRegulationScore(
        distressedFeatures,
        calmingPost,
      );

      // Sad post offers mild empathy but ranks below calming neutral content
      const sadPost = { sadness: 0.9 };
      const sadScore = service.calcMoodRegulationScore(
        distressedFeatures,
        sadPost,
      );

      // Positive post gets gentle weight without unfair negative penalty
      const joyPost = { joy: 0.9 };
      const joyScore = service.calcMoodRegulationScore(
        distressedFeatures,
        joyPost,
      );

      expect(calmingScore).toBeGreaterThan(0.4);
      expect(sadScore).toBeGreaterThan(0);
      expect(joyScore).toBeGreaterThan(0);
      expect(calmingScore).toBeGreaterThan(sadScore);
      expect(calmingScore).toBeGreaterThan(joyScore);
    });
  });

  describe("calcEmotionScore", () => {
    it("should calculate score incorporating risk penalties", () => {
      const features: EmotionRankingFeaturesDto = {
        userEmotionPreference: { joy: 0.5, neutral: 0.5 },
        last24hEmotionDistribution: { joy: 0.2 },
        negativeRatio7d: 0.1,
        emotionVolatility7d: 0.1,
        riskScore: 0.2,
        recentNegativityScore: 0.2,
        emotionMomentum: 0,
      };

      const post = {
        scores: { joy: 0.7, neutral: 0.3 },
        confidence: 0.9,
      };

      const score = service.calcEmotionScore(features, post);
      expect(score).toBeGreaterThan(0);
      expect(score).toBeLessThanOrEqual(1.0);
    });
  });
});
