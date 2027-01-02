import {
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectRedis } from '@nestjs-modules/ioredis';
import { ClientProxy } from '@nestjs/microservices';
import Redis from 'ioredis';
import { lastValueFrom, timeout } from 'rxjs';
import {
  RiskLevel,
  TriggerFlag,
  ProactiveInterventionDto,
  AnalysisResultEventPayload,
  ModerationAction,
  ModerationLabel,
  ChatbotCrisisAlertPayload,
} from '@repo/dtos';

import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  UserRiskState,
  UserRiskStateDocument,
} from 'src/mongo/schema/user_risk_states.schema';
import {
  InterventionResource,
  InterventionResourceDocument,
} from 'src/mongo/schema/intervention-resource.schema';
import {
  EmergencyHotline,
  EmergencyHotlineDocument,
} from 'src/mongo/schema/emergency-hotline.schema';
import {
  InterventionLog,
  InterventionLogDocument,
  TriggerSource,
} from 'src/mongo/schema/intervention-log.schema';
import { IntentSafetyMatcher } from './intent-safety.matcher';
import { InterventionSelectorService } from './intervention-selector.service';
import { MusicClientService } from '../client/music/music-client.service';
import { UserClientService } from '../client/user/user-client.service';

@Injectable()
export class ProactiveInterventionService {
  private readonly logger = new Logger(ProactiveInterventionService.name);

  constructor(
    @InjectModel(UserRiskState.name)
    private readonly riskStateModel: Model<UserRiskStateDocument>,
    @InjectModel(InterventionResource.name)
    private readonly resourceModel: Model<InterventionResourceDocument>,
    @InjectModel(EmergencyHotline.name)
    private readonly hotlineModel: Model<EmergencyHotlineDocument>,
    @InjectModel(InterventionLog.name)
    private readonly logModel: Model<InterventionLogDocument>,
    private readonly intentSafetyMatcher: IntentSafetyMatcher,
    private readonly selectorService: InterventionSelectorService,
    private readonly userClientService: UserClientService,
    @Optional() private readonly musicClientService?: MusicClientService,
    @Optional()
    @Inject('NOTIFICATION_SERVICE')
    private readonly notificationClient?: ClientProxy,
    @Optional() @InjectRedis() private readonly redis?: Redis,
  ) {}

  /**
   * Real-time: Đánh giá và phát tín hiệu can thiệp TỨC THÌ từ Kafka Event payload (<5ms)
   */
  async evaluateFromEvent(
    userId: string,
    payload: AnalysisResultEventPayload,
  ): Promise<ProactiveInterventionDto | null> {
    const moderation = payload.moderation;

    const hasSelfHarm =
      moderation?.label === ModerationLabel.SELF_HARM ||
      (moderation?.violations || []).some(
        (v) => (v.category || '').toUpperCase() === 'SELF_HARM',
      );

    const textToMatch = payload.content || moderation?.displayMessage || '';
    const hasEmergencyKeywords =
      this.intentSafetyMatcher.matchesEmergencyIntent(textToMatch);

    let riskLevel = RiskLevel.NORMAL;
    const triggers: TriggerFlag[] = [];

    // MỨC 1: KHẨN CẤP ĐE DỌA TÍNH MẠNG (SELF_HARM / TỰ SÁT TỨC THÌ)
    if (hasEmergencyKeywords || hasSelfHarm) {
      riskLevel = RiskLevel.CRISIS;
      triggers.push(TriggerFlag.SUICIDAL_IDEATION);
    }
    // MỨC 2: KHỦNG HOẢNG CẢM XÚC / TRẦM CẢM (EMOTIONAL_CRISIS)
    else if (
      moderation?.label === ModerationLabel.EMOTIONAL_CRISIS ||
      moderation?.action === ModerationAction.ALLOW_WITH_SUPPORT ||
      Boolean(moderation?.mentalHealthSupport)
    ) {
      riskLevel = RiskLevel.HIGH_RISK;
      triggers.push(TriggerFlag.LONG_TERM_SADNESS);
    }

    if (
      riskLevel === RiskLevel.NORMAL ||
      !(await this.isProactiveAllowed(userId))
    ) {
      return null;
    }

    // Chống spam cho cảnh báo non-crisis (HIGH_RISK); riêng CRISIS luôn ưu tiên gửi ngay để đảm bảo an toàn
    if (riskLevel !== RiskLevel.CRISIS) {
      const riskState = await this.riskStateModel
        .findOne({ userId }, { lastInterventionAt: 1 })
        .exec();
      if (
        this.isSpamCooldownActive(riskLevel, riskState?.lastInterventionAt)
      ) {
        this.logger.debug(
          `Skipping real-time ${riskLevel} intervention for user=${userId} due to active spam cooldown`,
        );
        return null;
      }
    }

    const primaryEmotion =
      (payload as any).emotions?.primaryEmotion ||
      (payload as any).primaryEmotion;

    const emotionVector =
      (payload as any).emotions?.scores || (payload as any).emotionVector;

    const intervention = await this.buildInterventionResponse(
      userId,
      riskLevel,
      riskLevel === RiskLevel.CRISIS ? 0.95 : 0.8,
      triggers,
      textToMatch,
      primaryEmotion,
      emotionVector,
    );

    if (intervention) {
      await this.persistAndEmitIntervention(
        userId,
        intervention,
        TriggerSource.REALTIME_EVENT,
      );
    }

    return intervention;
  }

  /**
   * Real-time: Xử lý cảnh báo khủng hoảng trực tiếp từ Chatbot
   */
  async evaluateFromChatbotCrisis(
    payload: ChatbotCrisisAlertPayload,
  ): Promise<ProactiveInterventionDto | null> {
    const { userId, riskLevel: rawRiskLevel, reason } = payload;

    if (!(await this.isProactiveAllowed(userId))) return null;

    let riskLevel = RiskLevel.CRISIS;
    const triggers: TriggerFlag[] = [TriggerFlag.SUICIDAL_IDEATION];

    if (rawRiskLevel.toLowerCase() === 'high') {
      riskLevel = RiskLevel.HIGH_RISK;
      triggers[0] = TriggerFlag.LONG_TERM_SADNESS;
    }

    const intervention = await this.buildInterventionResponse(
      userId,
      riskLevel,
      0.95, // High confidence from direct chatbot assessment
      triggers,
      reason,
      'fear', // primaryEmotion fallback
      {},
    );

    if (intervention) {
      await this.persistAndEmitIntervention(
        userId,
        intervention,
        TriggerSource.REALTIME_EVENT, // or maybe CHATBOT_CRISIS if we add it, but REALTIME_EVENT is fine
      );
    }

    return intervention;
  }

  /**
   * Cron Evaluation: Đánh giá user thụ động (Cron Job)
   */
  async evaluatePassiveUser(
    userId: string,
  ): Promise<ProactiveInterventionDto | null> {
    const riskState = await this.riskStateModel.findOne({ userId }).exec();
    if (!riskState || riskState.riskLevel === RiskLevel.NORMAL) {
      return null;
    }

    if (
      this.isSpamCooldownActive(
        riskState.riskLevel,
        riskState.lastInterventionAt,
      )
    ) {
      return null;
    }

    if (!(await this.isProactiveAllowed(userId))) return null;

    return this.emitPassiveIntervention(riskState);
  }

  async evaluatePassiveBatch(
    riskStates: UserRiskStateDocument[],
  ): Promise<number> {
    const candidates = riskStates.filter(
      (state) =>
        state.riskLevel !== RiskLevel.NORMAL &&
        !this.isSpamCooldownActive(state.riskLevel, state.lastInterventionAt),
    );
    const optedIn = await this.userClientService.getProactiveOptedInUserIds(
      candidates.map((state) => state.userId),
    );
    let count = 0;
    for (const state of candidates) {
      if (
        optedIn.has(state.userId) &&
        (await this.emitPassiveIntervention(state))
      ) {
        count++;
      }
    }
    return count;
  }

  private async isProactiveAllowed(userId: string): Promise<boolean> {
    const optedIn = await this.userClientService.getProactiveOptedInUserIds([
      userId,
    ]);
    return optedIn.has(userId);
  }

  private async emitPassiveIntervention(
    riskState: UserRiskStateDocument,
  ): Promise<ProactiveInterventionDto | null> {
    const userId = riskState.userId;
    const intervention = await this.buildInterventionResponse(
      userId,
      riskState.riskLevel,
      riskState.riskScore,
      riskState.riskTriggers as any,
    );

    if (intervention) {
      await this.persistAndEmitIntervention(
        userId,
        intervention,
        TriggerSource.PASSIVE_CRON,
      );
    }

    return intervention;
  }

  /**
   * Phản hồi can thiệp cấu trúc động từ MongoDB kết hợp Groq AI Selection Engine
   */
  async buildInterventionResponse(
    userId: string,
    riskLevel: RiskLevel,
    riskScore: number,
    triggers: TriggerFlag[] = [],
    content?: string,
    primaryEmotion?: string,
    emotionVector?: Record<string, number>,
  ): Promise<ProactiveInterventionDto | null> {
    const timestamp = new Date();

    switch (riskLevel) {
      case RiskLevel.NORMAL:
        return null;

      case RiskLevel.MILD_STRESS: {
        const musicSuggestions = this.musicClientService
          ? await this.musicClientService.getRelaxingMusicBySignal(
              undefined,
              riskLevel,
              5,
            )
          : [];

        return {
          userId,
          riskLevel,
          riskScore,
          triggers,
          suggestedAction: 'PLAYLIST_AND_TIPS',
          musicSuggestions,
          timestamp,
        };
      }

      case RiskLevel.MODERATE_RISK:
      case RiskLevel.HIGH_RISK: {
        const availableResources = await this.resourceModel
          .find({
            targetRiskLevels: riskLevel,
            isActive: true,
          })
          .exec();

        const selectedResource = await this.selectorService.selectBestResource(
          availableResources,
          {
            userId,
            riskLevel,
            riskScore,
            triggers,
            content,
            primaryEmotion,
            emotionVector,
          },
        );

        return {
          userId,
          riskLevel,
          riskScore,
          triggers,
          suggestedAction: 'MEDICAL_DOCUMENT',
          resource: selectedResource
            ? {
                id: selectedResource._id.toString(),
                title: selectedResource.title,
                description: selectedResource.description,
                targetRiskLevels: selectedResource.targetRiskLevels,
                mediaType: selectedResource.mediaType,
                mediaUrl: selectedResource.mediaUrl,
                sourceOrganization: selectedResource.sourceOrganization,
                referenceUrl: selectedResource.referenceUrl,
                thumbnailUrl: selectedResource.thumbnailUrl,
              }
            : undefined,
          chatbotPromptContext:
            'Chúng mình nhận thấy dạo này bạn có nhiều tâm sự u buồn. Trợ lý AI sẵn sàng lắng nghe và chia sẻ cùng bạn bất cứ lúc nào.',
          timestamp,
        };
      }

      case RiskLevel.CRISIS: {
        const hotlines = await this.hotlineModel
          .find({ isActive: true })
          .exec();

        const { primary, secondary } =
          this.selectorService.dispatchHotlines(hotlines);

        return {
          userId,
          riskLevel,
          riskScore,
          triggers,
          suggestedAction: 'CRISIS_HOTLINE',
          hotlineInfo: {
            number: primary ? primary.hotlineNumber : '115',
            organization: primary
              ? primary.organizationName
              : 'Cấp cứu Khẩn cấp 115',
            operatingHours:
              primary && primary.operatingHours
                ? primary.operatingHours
                : '24/7',
            primaryHotline: primary
              ? {
                  id: primary._id.toString(),
                  organizationName: primary.organizationName,
                  hotlineNumber: primary.hotlineNumber,
                  is247: primary.is247,
                  operatingHours: primary.operatingHours || '24/7',
                  operatingHoursConfig: primary.operatingHoursConfig,
                  description: primary.description,
                  websiteUrl: primary.websiteUrl,
                  isPrimary: primary.isPrimary,
                }
              : undefined,
            secondaryHotlines: secondary.map((sec) => ({
              id: sec._id.toString(),
              organizationName: sec.organizationName,
              hotlineNumber: sec.hotlineNumber,
              is247: sec.is247,
              operatingHours: sec.operatingHours || '24/7',
              operatingHoursConfig: sec.operatingHoursConfig,
              description: sec.description,
              websiteUrl: sec.websiteUrl,
              isPrimary: sec.isPrimary,
            })),
          },
          chatbotPromptContext:
            'Nếu bạn đang trải qua cảm giác quá sức, xin hãy nhớ rằng luôn có sự hỗ trợ sẵn sàng dành cho bạn.',
          timestamp,
        };
      }

      default:
        return null;
    }
  }

  /**
   * Lưu trạng thái can thiệp (cập nhật Cooldown + lưu Log Lịch sử) và phát sự kiện RabbitMQ PROACTIVE_INTERVENTION
   */
  private async persistAndEmitIntervention(
    userId: string,
    result: ProactiveInterventionDto,
    triggerSource: TriggerSource = TriggerSource.REALTIME_EVENT,
  ): Promise<void> {
    // 1. Cập nhật UserRiskState (Phục vụ chống spam Cooldown)
    await this.riskStateModel.updateOne(
      { userId },
      {
        $set: {
          lastInterventionAt: result.timestamp,
          lastInterventionType: result.suggestedAction,
        },
        $setOnInsert: {
          userId,
          riskLevel: result.riskLevel,
          riskScore: result.riskScore,
          riskTriggers: result.triggers,
        },
      },
      { upsert: true },
    );

    // 2. Lưu vết Lịch sử Can thiệp vào Collection intervention_logs (Phục vụ User xem lại & Admin Audit)
    try {
      const newLog = new this.logModel({
        userId,
        riskLevel: result.riskLevel,
        riskScore: result.riskScore,
        triggers: result.triggers,
        suggestedAction: result.suggestedAction,
        resourceDetails: result.resource,
        hotlineDetails: result.hotlineInfo,
        musicSuggestions: result.musicSuggestions,
        chatbotPromptContext: result.chatbotPromptContext,
        triggerSource,
      });
      await newLog.save();
      this.logger.log(
        `Created InterventionLog entry for user=${userId} riskLevel=${result.riskLevel} source=${triggerSource}`,
      );
    } catch (logErr) {
      this.logger.error(
        `Failed to save InterventionLog for user=${userId}`,
        logErr,
      );
    }

    // 2.5 Cập nhật Redis Hash emotion:longitudinal:{userId}
    if (this.redis) {
      const key = `emotion:longitudinal:${userId}`;
      try {
        await this.redis
          .pipeline()
          .hset(key, {
            hysteresis_risk_level: String(result.riskLevel),
            suggested_action: String(result.suggestedAction),
            chatbot_prompt_context: result.chatbotPromptContext ?? '',
            longitudinal_updated_at:
              result.timestamp instanceof Date
                ? result.timestamp.toISOString()
                : String(result.timestamp),
          })
          .expire(key, 86400)
          .exec();
      } catch (redisErr) {
        this.logger.warn(
          `Failed to update longitudinal Redis hash for user=${userId}`,
          redisErr,
        );
      }
    }

    // 3. Bắn Notification đến RabbitMQ queue (NestJS RMQ pattern)
    if (this.notificationClient) {
      try {
        await lastValueFrom(
          this.notificationClient
            .emit('proactive.intervention', result)
            .pipe(timeout(2000)),
        );
        this.logger.log(
          `Published PROACTIVE_INTERVENTION to RabbitMQ (proactive.intervention) for user=${userId}`,
        );
      } catch (err) {
        this.logger.warn(
          `Failed to publish PROACTIVE_INTERVENTION to RabbitMQ for user=${userId}`,
          err,
        );
      }
    }
  }

  /**
   * Lấy danh sách lịch sử can thiệp của User (Để hiển thị lại trên UI / Wellness Hub)
   */
  async getUserInterventionHistory(userId: string, limit = 20) {
    return this.logModel
      .find({ userId })
      .sort({ createdAt: -1 })
      .limit(limit)
      .exec();
  }

  /**
   * Lấy chi tiết một bản ghi lịch sử can thiệp của chính User (Để mở lại Modal hiển thị)
   */
  async getUserInterventionById(userId: string, id: string) {
    const item = await this.logModel.findOne({ _id: id, userId }).exec();
    if (!item) {
      throw new NotFoundException(`Intervention log with ID ${id} not found`);
    }
    return item;
  }

  /**
   * Kiểm tra Cooldown chống Spam thông báo
   */
  private isSpamCooldownActive(
    riskLevel: RiskLevel,
    lastInterventionAt?: Date,
  ): boolean {
    if (!lastInterventionAt) {
      return false;
    }

    const lastTime = new Date(lastInterventionAt).getTime();
    const now = Date.now();
    const elapsedMinutes = (now - lastTime) / (1000 * 60);

    if (riskLevel === RiskLevel.CRISIS) {
      return elapsedMinutes < 15;
    }

    if (
      riskLevel === RiskLevel.MILD_STRESS ||
      riskLevel === RiskLevel.MODERATE_RISK
    ) {
      return elapsedMinutes < 120;
    }

    if (riskLevel === RiskLevel.HIGH_RISK) {
      return elapsedMinutes < 60;
    }

    return false;
  }
}
