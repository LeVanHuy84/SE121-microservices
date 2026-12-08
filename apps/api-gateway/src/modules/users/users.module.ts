import { Module } from "@nestjs/common";
import { ClientsModule, Transport } from "@nestjs/microservices";
import { MICROSERVICES_CLIENTS } from "src/common/constants";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { UsersController } from "./users.controller";
import { MediaModule } from "../media/media.module";
import { ClerkClientProvider } from "src/providers/clerk-client.provider";
import { AdminUserController } from "./admin-user.controller";

@Module({
  imports: [
    ClientsModule.registerAsync([
      {
        name: MICROSERVICES_CLIENTS.USER_SOCIAL_SERVICE,
        imports: [ConfigModule],
        inject: [ConfigService],
        useFactory: (config: ConfigService) => ({
          transport: Transport.TCP,
          options: {
            host: config.get<string>("USER_SOCIAL_SERVICE_HOST") || "127.0.0.1",
            port: config.get<number>("USER_SOCIAL_SERVICE_PORT"),
          },
        }),
      },
      {
        name: MICROSERVICES_CLIENTS.CONTENT_FEED_SERVICE,
        imports: [ConfigModule],
        inject: [ConfigService],
        useFactory: (config: ConfigService) => ({
          transport: Transport.TCP,
          options: {
            host:
              config.get<string>("CONTENT_FEED_SERVICE_HOST") || "127.0.0.1",
            port: config.get<number>("CONTENT_FEED_SERVICE_PORT"),
          },
        }),
      },
    ]),
    MediaModule,
  ],
  providers: [ClerkClientProvider],
  controllers: [UsersController, AdminUserController],
  exports: [ClientsModule],
})
export class UserModule {}
