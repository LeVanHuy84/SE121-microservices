import { Module, ValidationPipe } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { ThrottlerModule } from "@nestjs/throttler";
import { LoadTestThrottlerGuard } from "./common/guards/load-test-throttler.guard";
import { PrometheusModule } from "@willsoto/nestjs-prometheus";
import { MetricsInterceptor } from "./common/interceptors/metrics.interceptor";
import { RpcTimeoutInterceptor } from "./common/interceptors/rpc-timeout.interceptor";

import { AuthModule } from "./modules/auth/auth.module";
import { ClerkAuthGuard } from "./modules/auth/clerk-auth.guard";
import { ChatModule } from "./modules/chat/chat.module";

import { RedisModule } from "@nestjs-modules/ioredis";
import { RabbitmqModule, CommonHealthModule } from "@repo/common";
import { HealthController } from "./modules/health/health.controller";
import { AdminModule } from "./modules/admin/admin.module";
import { EmotionModule } from "./modules/emotion/emotion.module";
import { FeedModule } from "./modules/feed/feed.module";
import { GroupModule } from "./modules/group/group.module";
import { LogModule } from "./modules/log/log.module";
import { MediaModule } from "./modules/media/media.module";
import { NotificationModule } from "./modules/notification/notification.module";
import { PostModule } from "./modules/posts/post.module";
import { SearchModule } from "./modules/search/search.module";
import { SocialModule } from "./modules/social/social.module";
import { UserModule } from "./modules/users/users.module";
import { ClerkClientProvider } from "./providers/clerk-client.provider";

import { ChatbotModule } from "./modules/chatbot/chatbot.module";

import { MusicModule } from "./modules/music/music.module";
import { PolicyModule } from "./modules/policy/policy.module";

@Module({
  imports: [
    CommonHealthModule,
    PrometheusModule.register(),
    ConfigModule.forRoot({
      isGlobal: true, // để không cần import ở các module khác
    }),

    AuthModule,
    PostModule,
    UserModule,
    PolicyModule,
    SocialModule,
    MediaModule,
    FeedModule,
    ThrottlerModule.forRoot({
      throttlers: [
        {
          ttl: 60000,
          limit: 200,
        },
      ],
    }),
    NotificationModule,
    RabbitmqModule.registerAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => ({
        urls: [
          configService.get<string>(
            "RABBITMQ_URL",
            "amqp://guest:guest@localhost:5672",
          ),
        ],
        exchanges: [
          { name: "notification", type: "topic" },
          { name: "broadcast", type: "fanout" },
        ],
      }),
      inject: [ConfigService],
    }),
    RedisModule.forRoot({
      type: "single",
      options: {
        host: process.env.REDIS_HOST,
        port: process.env.REDIS_PORT
          ? parseInt(process.env.REDIS_PORT, 10)
          : 6379,
      },
    }),
    GroupModule,
    SearchModule,

    ChatModule,

    EmotionModule,

    ChatbotModule,
    LogModule,
    AdminModule,
    MusicModule,
  ],

  providers: [
    ClerkClientProvider,
    {
      provide: APP_GUARD,
      useClass: ClerkAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: LoadTestThrottlerGuard,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: MetricsInterceptor,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: RpcTimeoutInterceptor,
    },
    {
      provide: "APP_PIPE",
      useValue: new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: {
          enableImplicitConversion: true,
        },
      }),
    },
  ],

  controllers: [HealthController],
})
export class AppModule {}
