import { Global, Logger, Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Pool } from "pg";
import * as schema from "./schema/schema";
import { drizzle, NodePgDatabase } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";

export const DRIZZLE = Symbol("drizzle-connection");
const WARM_CONNECTIONS = 10;
const logger = new Logger("DrizzleModule");

@Global()
@Module({
  providers: [
    {
      provide: DRIZZLE,
      inject: [ConfigService],
      useFactory: async (configService: ConfigService) => {
        const databaseUrl = configService.get<string>("DATABASE_URL");
        const hasSsl =
          databaseUrl?.includes("sslmode=require") ||
          configService.get<string>("DATABASE_SSL") === "true";
        const pool = new Pool({
          connectionString: databaseUrl,
          ssl: hasSsl ? { rejectUnauthorized: false } : false,
          max: 20,
          min: WARM_CONNECTIONS,
          idleTimeoutMillis: 0,
          keepAlive: true,
          keepAliveInitialDelayMillis: 10_000,
          connectionTimeoutMillis: 5_000,
        });
        pool.setMaxListeners(0);
        pool.on("error", (error) => {
          logger.warn(`Idle Postgres connection lost: ${error.message}`);
        });

        // Hold the clients until all checkouts settle to open distinct connections.
        const warmup = await Promise.allSettled(
          Array.from({ length: WARM_CONNECTIONS }, () => pool.connect()),
        );
        let warmed = 0;
        for (const connection of warmup) {
          if (connection.status === "fulfilled") {
            connection.value.release();
            warmed++;
          }
        }
        if (warmed < WARM_CONNECTIONS) {
          logger.warn(
            `Preopened ${warmed} of ${WARM_CONNECTIONS} Postgres connections.`,
          );
        }

        const db = drizzle(pool, { schema }) as NodePgDatabase<typeof schema>;

        // Run migrations programmatically
        // await migrate(db, { migrationsFolder: "./drizzle" });

        return db;
      },
    },
  ],
  exports: [DRIZZLE],
})
export class DrizzleModule {}
