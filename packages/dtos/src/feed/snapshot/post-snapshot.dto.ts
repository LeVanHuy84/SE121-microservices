import { Expose, Type } from 'class-transformer';
import {
  Audience,
  Emotion,
  ModerationAction,
  ReactionType,
} from '../../social/enums';
import { MediaItemDTO } from '../../common/media.dto';
import { PostStatDTO } from '../../common';

import { BaseUserDTO } from '../../user/get-user.dto';

export class GroupInfoDTO {
  @Expose()
  id: string;
  @Expose()
  name: string;
  @Expose()
  avatarUrl?: string;
}

export class PostSnapshotDTO {
  @Expose()
  postId: string;

  @Expose()
  userId: string;

  @Expose()
  @Type(() => BaseUserDTO)
  user?: BaseUserDTO;

  groupId?: string;

  @Expose()
  group?: GroupInfoDTO;

  @Expose()
  audience?: Audience;

  @Expose()
  content?: string;

  @Expose()
  @Type(() => MediaItemDTO)
  mediaPreviews?: MediaItemDTO[];

  @Expose()
  mediaRemaining?: number;

  @Expose()
  mainEmotion?: Emotion;

  @Expose()
  secondaryEmotions?: Emotion[];

  @Expose()
  moderationAction?: ModerationAction;

  @Expose()
  hasWarning?: boolean;

  @Expose()
  warningReason?: string;

  @Expose()
  needsMentalSupport?: boolean;

  @Expose()
  createdAt: Date;

  @Expose()
  reactedType?: ReactionType;

  @Expose()
  @Type(() => PostStatDTO)
  postStat?: PostStatDTO;
}
