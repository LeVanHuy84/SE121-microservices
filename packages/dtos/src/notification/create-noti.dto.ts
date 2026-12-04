import { Type } from 'class-transformer';
import {
  IsArray,
  IsEnum,
  IsISO8601,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { ChannelNotification } from './enums/channel-notication.enum';
import { NotiTargetType } from './enums/noti-target-type.enum';
import { NotificationCategory } from './enums/notification-category.enum';
import { NotificationSeverity } from './enums/notification-severity.enum';

class MetaDto {
  @IsOptional()
  @IsNumber()
  maxRetries?: number;

  @IsOptional()
  @IsNumber()
  priority?: number;

  // Cho phép thêm key-value tùy ý
  [k: string]: any;
}

export class NotificationPayload {
  targetType: NotiTargetType;
  targetId: string; // để điều hướng
  actorName?: string;
  actorAvatar?: string; // hiển thị thông tin user hoặc group
  content: string;
  category?: NotificationCategory;
  severity?: NotificationSeverity;
  title?: string;
  actionUrl?: string;
  metadata?: Record<string, any>;
}

export class CreateNotificationDto {
  @IsOptional()
  @IsString()
  requestId?: string; // for idempotency

  @IsString()
  userId: string;

  @IsString()
  type: string;

  @Type(() => NotificationPayload)
  payload: NotificationPayload;

  @IsArray()
  @IsEnum(ChannelNotification, { each: true })
  channels: ChannelNotification[]; // override preference

  @IsOptional()
  @IsISO8601()
  sendAt?: Date; // ISO string for scheduling

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => MetaDto)
  meta?: MetaDto;

  @IsOptional()
  @IsEnum(NotificationCategory)
  category?: NotificationCategory;

  @IsOptional()
  @IsEnum(NotificationSeverity)
  severity?: NotificationSeverity;

  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsString()
  actionUrl?: string;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, any>;
}
