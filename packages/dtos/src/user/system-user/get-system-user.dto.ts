import { Expose, Type } from 'class-transformer';
import { SystemRole, UserStatus } from '../enums';
import { UserTrustStatsDTO } from './user-trust-stats.dto';

export class SystemUserDTO {
  @Expose()
  id: string;
  @Expose()
  email: string;
  @Expose()
  firstName: string;
  @Expose()
  lastName: string;
  @Expose()
  role: SystemRole;
  @Expose()
  status: UserStatus;
  @Expose()
  createdAt: Date;
  @Expose()
  @Type(() => UserTrustStatsDTO)
  trustStats?: UserTrustStatsDTO;
}
