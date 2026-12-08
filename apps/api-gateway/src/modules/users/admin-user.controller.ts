import {
  Body,
  Controller,
  Get,
  Inject,
  Logger,
  Param,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import { ClientProxy } from "@nestjs/microservices";
import {
  CreateSystemUserDTO,
  PageResponse,
  SystemRole,
  SystemUserDTO,
  SystemUserQueryDTO,
  UserTrustStatsDTO,
} from "@repo/dtos";
import { catchError, lastValueFrom, of } from "rxjs";
import { MICROSERVICES_CLIENTS } from "src/common/constants";
import { CurrentUserId } from "src/common/decorators/current-user-id.decorator";
import { RequireRole } from "src/common/decorators/require-role.decorator";
@Controller("users/admin")
export class AdminUserController {
  private readonly logger = new Logger(AdminUserController.name);

  constructor(
    @Inject(MICROSERVICES_CLIENTS.USER_SOCIAL_SERVICE)
    private client: ClientProxy,
    @Inject(MICROSERVICES_CLIENTS.CONTENT_FEED_SERVICE)
    private contentFeedClient: ClientProxy,
  ) {}

  @Get("system-users")
  @RequireRole(SystemRole.ADMIN, SystemRole.MODERATOR)
  async getSystemUsers(
    @Query() filter: SystemUserQueryDTO,
  ): Promise<PageResponse<SystemUserDTO>> {
    const pageResult = await lastValueFrom(
      this.client.send<PageResponse<SystemUserDTO>>("get-system-users", filter),
    );

    const userIds = (pageResult?.data || []).map((u) => u.id).filter(Boolean);
    if (userIds.length === 0) {
      return pageResult;
    }

    const statsMap = await lastValueFrom(
      this.contentFeedClient
        .send<
          Record<string, UserTrustStatsDTO>
        >("moderation.admin.get-user-trust-stats", userIds)
        .pipe(
          catchError((err) => {
            this.logger.warn(
              `Failed to fetch user trust stats: ${err?.message || err}`,
            );
            return of({} as Record<string, UserTrustStatsDTO>);
          }),
        ),
    );

    return {
      ...pageResult,
      data: pageResult.data.map((user) => ({
        ...user,
        trustStats: statsMap[user.id],
      })),
    };
  }

  @Get(":userId/trust-stats")
  @RequireRole(SystemRole.ADMIN, SystemRole.MODERATOR)
  async getUserTrustStats(
    @Param("userId") userId: string,
  ): Promise<UserTrustStatsDTO | null> {
    const statsMap = await lastValueFrom(
      this.contentFeedClient.send<Record<string, UserTrustStatsDTO>>(
        "moderation.admin.get-user-trust-stats",
        [userId],
      ),
    );
    return statsMap[userId] ?? null;
  }

  @Post("system-users")
  @RequireRole(SystemRole.ADMIN)
  createSystemUser(
    @Body() dto: CreateSystemUserDTO,
    @CurrentUserId() actorId: string,
  ) {
    return this.client.send("create-system-user", { dto, actorId });
  }

  @Patch("system-users/:userId/role")
  @RequireRole(SystemRole.ADMIN)
  updateSystemUserRole(
    @Param("userId") userId: string,
    @Body("role") role: SystemRole,
    @CurrentUserId() actorId: string,
  ) {
    return this.client.send("update-system-user-role", {
      userId,
      role,
      actorId,
    });
  }

  @Post(":userId/ban")
  @RequireRole(SystemRole.MODERATOR, SystemRole.ADMIN)
  banUser(@Param("userId") userId: string, @CurrentUserId() actorId: string) {
    return this.client.send("ban-user", { userId, actorId });
  }

  @Post(":userId/unban")
  @RequireRole(SystemRole.MODERATOR, SystemRole.ADMIN)
  unbanUser(@Param("userId") userId: string, @CurrentUserId() actorId: string) {
    return this.client.send("unban-user", { userId, actorId });
  }
}
