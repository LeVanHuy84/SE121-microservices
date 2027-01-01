import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Logger,
  Param,
  Post,
  Put,
  Query,
} from "@nestjs/common";
import { ClientProxy } from "@nestjs/microservices";
import { firstValueFrom, timeout } from "rxjs";
import {
  CreateEmergencyHotlineDto,
  CreateInterventionResourceDto,
  RiskLevel,
  SystemRole,
  UpdateEmergencyHotlineDto,
  UpdateInterventionResourceDto,
} from "@repo/dtos";
import { MICROSERVICES_CLIENTS } from "src/common/constants";
import { RequireRole } from "src/common/decorators/require-role.decorator";

@Controller("admin/interventions")
export class AdminInterventionController {
  private readonly logger = new Logger(AdminInterventionController.name);

  constructor(
    @Inject(MICROSERVICES_CLIENTS.EMOTION_INTELLIGENCE_SERVICE)
    private readonly client: ClientProxy,
    @Inject(MICROSERVICES_CLIENTS.CONTENT_FEED_SERVICE)
    private readonly contentFeedClient: ClientProxy,
  ) {}

  private async attachResourceMedia(
    urls: Array<string | undefined>,
    contentId?: string,
  ): Promise<void> {
    const validUrls = urls.filter(
      (u): u is string => typeof u === "string" && u.trim().length > 0,
    );
    if (!validUrls.length) return;
    try {
      await firstValueFrom(
        this.contentFeedClient
          .send("media.attachByUrls", { urls: validUrls, contentId })
          .pipe(timeout(2000)),
      );
    } catch (err) {
      this.logger.warn(
        `Failed to mark intervention resource media as ATTACHED (non-blocking): ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  // --- Intervention Resources Endpoints ---
  @Get("resources")
  @RequireRole(SystemRole.ADMIN, SystemRole.MODERATOR)
  async getInterventionResources() {
    return await firstValueFrom(
      this.client.send("emotion-admin.intervention.resource.list", {}),
    );
  }

  @Post("resources")
  @RequireRole(SystemRole.ADMIN)
  async createInterventionResource(@Body() dto: CreateInterventionResourceDto) {
    const created = await firstValueFrom(
      this.client.send("emotion-admin.intervention.resource.create", dto),
    );
    await this.attachResourceMedia(
      [dto.mediaUrl, dto.thumbnailUrl],
      created?._id ? String(created._id) : undefined,
    );
    return created;
  }

  @Put("resources/:id")
  @RequireRole(SystemRole.ADMIN)
  async updateInterventionResource(
    @Param("id") id: string,
    @Body() dto: UpdateInterventionResourceDto,
  ) {
    const updated = await firstValueFrom(
      this.client.send("emotion-admin.intervention.resource.update", {
        id,
        dto,
      }),
    );
    await this.attachResourceMedia(
      [dto.mediaUrl, dto.thumbnailUrl],
      id,
    );
    return updated;
  }

  @Delete("resources/:id")
  @RequireRole(SystemRole.ADMIN)
  async deleteInterventionResource(@Param("id") id: string) {
    return await firstValueFrom(
      this.client.send("emotion-admin.intervention.resource.delete", { id }),
    );
  }

  // --- Emergency Hotlines Endpoints ---
  @Get("hotlines")
  @RequireRole(SystemRole.ADMIN, SystemRole.MODERATOR)
  async getEmergencyHotlines() {
    return await firstValueFrom(
      this.client.send("emotion-admin.intervention.hotline.list", {}),
    );
  }

  @Post("hotlines")
  @RequireRole(SystemRole.ADMIN)
  async createEmergencyHotline(@Body() dto: CreateEmergencyHotlineDto) {
    return await firstValueFrom(
      this.client.send("emotion-admin.intervention.hotline.create", dto),
    );
  }

  @Put("hotlines/:id")
  @RequireRole(SystemRole.ADMIN)
  async updateEmergencyHotline(
    @Param("id") id: string,
    @Body() dto: UpdateEmergencyHotlineDto,
  ) {
    return await firstValueFrom(
      this.client.send("emotion-admin.intervention.hotline.update", {
        id,
        dto,
      }),
    );
  }

  @Delete("hotlines/:id")
  @RequireRole(SystemRole.ADMIN)
  async deleteEmergencyHotline(@Param("id") id: string) {
    return await firstValueFrom(
      this.client.send("emotion-admin.intervention.hotline.delete", { id }),
    );
  }
}
