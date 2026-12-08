import { Transform } from 'class-transformer';
import { IsBoolean, IsEnum, IsOptional, IsString } from 'class-validator';
import { CursorPaginationDTO } from '../pagination/cursor-pagination.dto';
import { NotificationPayload } from './create-noti.dto';
import { NotificationCategory } from './enums/notification-category.enum';
import { NotificationSeverity } from './enums/notification-severity.enum';

export class GetNotificationQueryDto extends CursorPaginationDTO {
  @IsOptional()
  @IsString()
  type?: string;

  @IsOptional()
  @IsEnum(NotificationCategory)
  category?: NotificationCategory;

  @IsOptional()
  @Transform(
    ({ obj, key }) => {
      // Implicit conversion turns the nonempty string 'false' into true.
      const value: unknown = obj[key];
      if (value === 'true' || value === true) return true;
      if (value === 'false' || value === false) return false;
      return value;
    },
    { toClassOnly: true },
  )
  @IsBoolean()
  isRead?: boolean;
}

export class NotificationResponseDto {
  _id: string;
  userId: string;
  type: string;
  category?: NotificationCategory;
  severity?: NotificationSeverity;
  title?: string;
  message?: string | null;
  actionUrl?: string;
  metadata?: Record<string, any>;
  payload: NotificationPayload;
  status: string;
  createdAt: string; // ISO string
  updatedAt: string; // ISO string
}
