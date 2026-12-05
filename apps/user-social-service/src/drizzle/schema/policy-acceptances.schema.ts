import { pgTable, primaryKey, timestamp, varchar } from "drizzle-orm/pg-core";
import { users } from "./users.schema";

export const policyAcceptances = pgTable(
  "policy_acceptances",
  {
    userId: varchar("user_id", { length: 255 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: varchar("policy_type", { length: 32 }).notNull(),
    version: varchar("version", { length: 32 }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.type, table.version] }),
  ],
);
