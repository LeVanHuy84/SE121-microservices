import { Expose } from 'class-transformer';

export enum TrustLevel {
  GOOD = 'GOOD',
  WARNING = 'WARNING',
  HIGH_RISK = 'HIGH_RISK',
}

export class UserTrustStatsDTO {
  @Expose()
  trustScore: number;

  @Expose()
  trustLevel: TrustLevel;

  @Expose()
  windowDays: number;

  @Expose()
  recentHardBlockCount: number;

  @Expose()
  recentHateSpeechCount: number;

  @Expose()
  recentSevereViolationCount: number;

  @Expose()
  recentWarningCount: number;

  @Expose()
  totalHardBlockCount: number;

  @Expose()
  totalHateSpeechCount: number;

  @Expose()
  totalWarningCount: number;
}
