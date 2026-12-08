import { TcpMessagePattern } from "@repo/common";
import { Controller } from "@nestjs/common";
import { ModerationService } from "./moderation.service";
import { Payload } from "@nestjs/microservices";
import {
  AdminAppealQuery,
  AdminModerationQuery,
  AppealStatus,
  CommentResponseDTO,
  CreateAdminReviewAppealDTO,
  CreateAppealRequestDTO,
  GetMyModerationQuery,
  PostResponseDTO,
  ShareResponseDTO,
  SystemRole,
  TargetType,
} from "@repo/dtos";
import { ModerationAppealService } from "./appeal.service";

@Controller("moderation")
export class ModerationController {
  constructor(
    private readonly moderationService: ModerationService,
    private readonly appealService: ModerationAppealService,
  ) {}

  @TcpMessagePattern("moderation.get-my-records")
  async getMyModerationRecords(
    @Payload() payload: { userId: string; query: GetMyModerationQuery },
  ) {
    const { userId, query } = payload;
    return this.moderationService.getMyModerationRecords(userId, query);
  }

  @TcpMessagePattern("moderation.get-record-detail")
  async getModerationRecordDetail(
    @Payload() payload: { id: string; userId?: string; role?: SystemRole },
  ) {
    const { id, userId, role } = payload;
    return this.moderationService.getModerationRecordDetail(id, userId, role);
  }

  @TcpMessagePattern("moderation.admin.get-records")
  async getModerationRecordByAdmin(@Payload() query: AdminModerationQuery) {
    return this.moderationService.getModerationRecordsByAdmin(query);
  }

  @TcpMessagePattern("moderation.admin.get-user-trust-stats")
  async getUserTrustStatsBatch(@Payload() userIds: string[]) {
    return this.moderationService.getUserTrustStatsBatch(userIds);
  }

  @TcpMessagePattern("moderation.create-appeal")
  async createAppeal(
    @Payload()
    payload: {
      userId: string;
      createAppealDTO: CreateAppealRequestDTO;
    },
  ) {
    const { userId, createAppealDTO } = payload;
    return this.appealService.createAppeal(userId, createAppealDTO);
  }

  @TcpMessagePattern("moderation.admin.review-appeal")
  async adminReviewAppeal(
    @Payload()
    payload: {
      userId: string;
      appealId: string;
      reviewResult: CreateAdminReviewAppealDTO;
    },
  ) {
    const { userId, appealId, reviewResult } = payload;
    return this.appealService.adminReviewAppeal(userId, appealId, reviewResult);
  }

  @TcpMessagePattern("moderation.admin.get-appeals")
  async getListAppeal(@Payload() query: AdminAppealQuery) {
    return this.appealService.getListAppeal(query);
  }

  @TcpMessagePattern("moderation.admin.restore-content")
  async applyFinalDecision(
    @Payload()
    payload: {
      adminId: string;
      moderationId: string;
      status: AppealStatus;
    },
  ) {
    const { adminId, moderationId, status } = payload;
    return this.moderationService.applyFinalDecision(
      moderationId,
      status,
      false,
      adminId,
    );
  }

  @TcpMessagePattern("internal.get_target_content")
  async getTargetContent(
    @Payload() payload: { targetId: string; targetType: TargetType },
  ): Promise<PostResponseDTO | CommentResponseDTO | ShareResponseDTO | null> {
    const { targetId, targetType } = payload;
    return this.moderationService.getTargetContent(targetId, targetType);
  }
}
