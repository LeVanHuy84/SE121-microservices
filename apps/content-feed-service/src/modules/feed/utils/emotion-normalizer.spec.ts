import 'reflect-metadata';
import {
  ensureCanonicalEmotion,
  getSafeEmotionMultiplier,
  isCanonicalEmotion,
  normalizeEmotionEnum,
  normalizeEmotionKey,
  normalizeEmotionScores,
  normalizeUserAffinity,
} from './emotion-normalizer';

describe('emotion-normalizer', () => {
  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('normalizes enum and emotion keys', () => {
    expect(normalizeEmotionEnum(undefined)).toBe('');
    expect(normalizeEmotionEnum('JOY')).toBe('joy');
    expect(normalizeEmotionKey(undefined)).toBe('');
    expect(normalizeEmotionKey('JOY')).toBe('joy');
    expect(normalizeEmotionKey('love')).toBe('love');
    expect(isCanonicalEmotion('joy')).toBe(true);
    expect(isCanonicalEmotion('invalid')).toBe(false);
    expect(isCanonicalEmotion(undefined)).toBe(false);
  });

  it('normalizes scores and filters out invalid keys', () => {
    expect(normalizeEmotionScores(undefined)).toEqual({});
    expect(
      normalizeEmotionScores({
        JOY: 0.8,
        SADNESS: 0.1,
        love: 0.5,
        ANGER: Number.NaN,
      }),
    ).toEqual({ joy: 0.8, sadness: 0.1 });
  });

  it('normalizes and clamps user affinity scores', () => {
    expect(normalizeUserAffinity(undefined)).toEqual({});
    expect(
      normalizeUserAffinity({
        JOY: 1.5,
        SADNESS: -0.2,
        invalid: 0.4,
      }),
    ).toEqual({ joy: 1, sadness: 0 });
  });

  it('returns safe multipliers and enforces canonical emotions', () => {
    expect(getSafeEmotionMultiplier({ joy: 1.3 }, 'JOY')).toBe(1.3);
    expect(getSafeEmotionMultiplier({ joy: 1.3 }, 'unknown', 0.9)).toBe(0.9);
    expect(getSafeEmotionMultiplier({ joy: 1.3 }, undefined)).toBe(1.0);
    expect(ensureCanonicalEmotion(undefined)).toBe('');
    expect(ensureCanonicalEmotion('JOY')).toBe('joy');
    expect(ensureCanonicalEmotion('love')).toBe('');
  });
});
