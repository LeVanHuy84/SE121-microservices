import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { ProactiveInterventionService } from '../proactive-intervention/proactive-intervention.service';
import type { RiskDetectedEvent } from './ai.types';

@Injectable()
export class AiConsumer {
  private readonly logger = new Logger(AiConsumer.name);

  constructor(
    private readonly proactiveInterventionService: ProactiveInterventionService,
  ) {}

  @OnEvent('risk.detected')
  handleRiskDetected(event: RiskDetectedEvent): void {
    void this.proactiveInterventionService
      .evaluatePassiveUser(event.userId)
      .catch((error: unknown) => {
        this.logger.error(
          `Proactive intervention handling failed user=${event.userId}`,
          error instanceof Error ? error.stack : String(error),
        );
      });
  }
}
