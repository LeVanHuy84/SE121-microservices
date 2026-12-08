import { Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { ClientsModule, Transport } from "@nestjs/microservices";
import { MICROSERVICES_CLIENTS } from "src/common/constants";
import { MediaController } from "./media.controller";

@Module({
  imports: [
    ClientsModule.registerAsync([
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
      {
        name: MICROSERVICES_CLIENTS.CHAT_SERVICE,
        imports: [ConfigModule],
        inject: [ConfigService],
        useFactory: (config: ConfigService) => ({
          transport: Transport.TCP,
          options: {
            host: config.get<string>("CHAT_SERVICE_HOST") || "127.0.0.1",
            port: config.get<number>("CHAT_SERVICE_PORT"),
          },
        }),
      },
    ]),
  ],
  controllers: [MediaController],
  exports: [ClientsModule],
})
export class MediaModule {}
