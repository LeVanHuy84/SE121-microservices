import { PostgresConnectionOptions } from "typeorm/driver/postgres/PostgresConnectionOptions";
import * as path from "path";
import { registerAs } from "@nestjs/config";
import { PostgresProcessedEvent } from "@repo/common";

export default registerAs(
  "dbconfig.dev",
  (): PostgresConnectionOptions => ({
    url: process.env.POSTGRES_URL,
    type: "postgres",
    entities: [
      path.resolve(__dirname, "..") + "/**/*.entity{.ts,.js}",
      PostgresProcessedEvent,
    ],
    migrations: [path.resolve(__dirname, "..") + "/migrations/*{.ts,.js}"],
    migrationsRun:
      process.env.TYPEORM_MIGRATIONS_RUN !== "false" &&
      (process.env.SERVICE_ROLE || "all").toLowerCase() !== "worker",
    extra: {
      max: process.env.POSTGRES_POOL_MAX
        ? parseInt(process.env.POSTGRES_POOL_MAX, 10)
        : 100,
      min: 1,
      idleTimeoutMillis: 60_000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10_000,
      connectionTimeoutMillis: 5000,
    },
    synchronize:
      process.env.NODE_ENV !== "production" &&
      process.env.TYPEORM_SYNCHRONIZE === "true",
  }),
);
