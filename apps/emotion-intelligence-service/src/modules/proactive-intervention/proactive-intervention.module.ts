import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ClientsModule, Transport } from '@nestjs/microservices';
import { IntentSafetyMatcher } from './intent-safety.matcher';
import { ProactiveInterventionService } from './proactive-intervention.service';
import { InterventionSelectorService } from './intervention-selector.service';
import { ProactiveCron } from './proactive.cron';
import { MusicClientModule } from '../client/music/music-client.module';
import { UserClientModule } from '../client/user/user-client.module';

import { MongooseModule } from '@nestjs/mongoose';
import {
  UserRiskState,
  UserRiskStateSchema,
} from 'src/mongo/schema/user_risk_states.schema';
import {
  InterventionResource,
  InterventionResourceSchema,
} from 'src/mongo/schema/intervention-resource.schema';
import {
  EmergencyHotline,
  EmergencyHotlineSchema,
} from 'src/mongo/schema/emergency-hotline.schema';
import {
  InterventionLog,
  InterventionLogSchema,
} from 'src/mongo/schema/intervention-log.schema';

import { ProactiveInterventionController } from './proactive-intervention.controller';

@Module({
  controllers: [ProactiveInterventionController],
  imports: [
    MongooseModule.forFeature([
      { name: UserRiskState.name, schema: UserRiskStateSchema },
      { name: InterventionResource.name, schema: InterventionResourceSchema },
      { name: EmergencyHotline.name, schema: EmergencyHotlineSchema },
      { name: InterventionLog.name, schema: InterventionLogSchema },
    ]),
    MusicClientModule,
    UserClientModule,
    ClientsModule.registerAsync([
      {
        name: 'NOTIFICATION_SERVICE',
        imports: [ConfigModule],
        inject: [ConfigService],
        useFactory: (config: ConfigService) => {
          const explicitUrl = config.get<string>('RABBITMQ_URL');
          const user = config.get<string>('RABBITMQ_USER') || 'guest';
          const pass = config.get<string>('RABBITMQ_PASS') || 'guest';
          const host = config.get<string>('RABBITMQ_HOST') || 'localhost';
          const port = config.get<string>('RABBITMQ_PORT') || '5672';
          const queue =
            config.get<string>('RABBITMQ_QUEUE') || 'create_notification_queue';
          const url = explicitUrl || `amqp://${user}:${pass}@${host}:${port}`;

          return {
            transport: Transport.RMQ,
            options: {
              urls: [url],
              queue,
              queueOptions: {
                durable: true,
              },
            },
          };
        },
      },
    ]),
  ],
  providers: [
    IntentSafetyMatcher,
    InterventionSelectorService,
    ProactiveInterventionService,
    ProactiveCron,
  ],
  exports: [
    IntentSafetyMatcher,
    InterventionSelectorService,
    ProactiveInterventionService,
  ],
})
export class ProactiveInterventionModule {}
