import { initOTel, StructuredLoggerService } from "@repo/common";
initOTel("content-feed-service", { collectDefaultMetrics: false });

import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { MicroserviceOptions, Transport } from "@nestjs/microservices";
import {
  ExceptionsFilter,
  RpcMetricsInterceptor,
  TraceContextInterceptor,
} from "@repo/common";
import { Kafka } from "kafkajs";
import { EventTopic } from "@repo/dtos";

async function ensureKafkaTopics() {
  const brokers = (process.env.KAFKA_BROKERS || "localhost:9092").split(",");
  const kafka = new Kafka({
    clientId: "content-feed-service-admin",
    brokers,
  });
  const admin = kafka.admin();
  try {
    await admin.connect();
    const existingTopics = await admin.listTopics();
    const requiredTopics = [...Object.values(EventTopic)];
    const topicsToCreate = requiredTopics
      .filter((topic) => !existingTopics.includes(topic))
      .map((topic) => ({ topic }));

    if (topicsToCreate.length > 0) {
      console.log(
        `Auto-creating Kafka topics: ${topicsToCreate.map((t) => t.topic).join(", ")}`,
      );
      await admin.createTopics({
        topics: topicsToCreate,
      });
    }
  } catch (error: any) {
    console.warn(
      "Failed to ensure Kafka topics exist:",
      error.message || error,
    );
  } finally {
    await admin.disconnect().catch(() => {});
  }
}

async function bootstrap() {
  const serviceRole = (process.env.SERVICE_ROLE || "all").toLowerCase();
  if (!["all", "api", "worker"].includes(serviceRole)) {
    throw new Error(
      `Invalid SERVICE_ROLE="${serviceRole}". Expected "all", "api", or "worker".`,
    );
  }
  const runApi = serviceRole === "all" || serviceRole === "api";
  const runWorker = serviceRole === "all" || serviceRole === "worker";

  // Ensure required Kafka topics are created only when running Kafka consumers.
  if (runWorker) {
    await ensureKafkaTopics();
  }

  const app = await NestFactory.create(AppModule, {
    logger: new StructuredLoggerService("content-feed-service"),
    rawBody: true,
  });
  app.enableShutdownHooks();
  app.useGlobalFilters(new ExceptionsFilter());
  app.useGlobalInterceptors(
    new TraceContextInterceptor(),
    new RpcMetricsInterceptor("content-feed-service"),
  );

  if (runApi) {
    // 1) TCP Microservice for API Gateway communication
    app.connectMicroservice<MicroserviceOptions>(
      {
        transport: Transport.TCP,
        options: {
          host: "0.0.0.0",
          port: parseInt(process.env.PORT || "4002", 10),
        },
      },
      { inheritAppConfig: true },
    );

    // 2) Redis Microservice if needed by post controllers
    app.connectMicroservice<MicroserviceOptions>(
      {
        transport: Transport.REDIS,
        options: {
          port: parseInt(process.env.REDIS_PORT || "6379", 10),
          host: process.env.REDIS_HOST || "localhost",
        },
      },
      { inheritAppConfig: true },
    );
  }

  if (runWorker) {
    // 3) RabbitMQ Microservice for Realtime Notifications Queue
    app.connectMicroservice<MicroserviceOptions>(
      {
        transport: Transport.RMQ,
        options: {
          urls: [
            `amqp://${process.env.RABBITMQ_USER || "guest"}:${process.env.RABBITMQ_PASS || "guest"}` +
              `@${process.env.RABBITMQ_HOST || "localhost"}:${process.env.RABBITMQ_PORT || "5672"}`,
          ],
          queue: process.env.RABBITMQ_QUEUE || "create_notification_queue",
          queueOptions: {
            durable: true,
          },
          noAck: false,
        },
      },
      { inheritAppConfig: true },
    );

    // 4) Kafka Microservice for cross-domain Async Event Patterns
    const kafkaFromBeginning = process.env.KAFKA_FROM_BEGINNING === "true";
    app.connectMicroservice<MicroserviceOptions>(
      {
        transport: Transport.KAFKA,
        options: {
          client: {
            brokers: (process.env.KAFKA_BROKERS || "localhost:9092").split(","),
            clientId: process.env.KAFKA_CLIENT_ID || "content-feed-service",
          },
          consumer: {
            groupId: process.env.KAFKA_GROUP_ID
              ? `${process.env.KAFKA_GROUP_ID}-content-feed`
              : "content-feed-service-group",
            sessionTimeout: 10000,
            heartbeatInterval: 3000,
          },
          subscribe: {
            fromBeginning: kafkaFromBeginning,
          },
          run: {
            autoCommit: false,
            eachBatchAutoResolve: false,
          },
          commitAfterFunctionCompleted: false,
        },
      },
      { inheritAppConfig: true },
    );
  }

  // Start all connected microservices
  await app.startAllMicroservices();

  if (runApi) {
    // Listen HTTP on 4200 (Media upload gateway target)
    const httpPort = parseInt(process.env.HTTP_PORT || "4200", 10);
    await app.listen(httpPort);
    console.log(
      `[Content Feed Service] Started (role=${serviceRole}) - HTTP: ${httpPort}, TCP: ${process.env.PORT || "4002"}`,
    );
  } else {
    // Trigger full lifecycle hooks (onModuleInit / onApplicationBootstrap)
    // so @nestjs/schedule registers and starts all @Cron jobs in worker mode.
    await app.init();
    console.log(
      `[Content Feed Service] Worker Started (role=${serviceRole}) - Kafka/RMQ/Cron active`,
    );
  }
}

bootstrap();
