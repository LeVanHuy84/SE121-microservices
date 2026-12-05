import { Inject, Injectable } from "@nestjs/common";
import {
  AcceptPoliciesRpcResult,
  PolicyStatusDto,
  PolicyType,
  PolicyVersionDto,
} from "@repo/dtos";
import { and, eq, or } from "drizzle-orm";
import { NodePgDatabase } from "drizzle-orm/node-postgres";
import { DRIZZLE } from "src/drizzle/drizzle.module";
import * as schema from "src/drizzle/schema/schema";

const CURRENT_POLICIES: Readonly<Record<PolicyType, string>> = {
  [PolicyType.TERMS]: "1.0",
  [PolicyType.PRIVACY]: "1.0",
  [PolicyType.AI_CHAT]: "1.0",
};

@Injectable()
export class PolicyService {
  constructor(
    @Inject(DRIZZLE) private readonly db: NodePgDatabase<typeof schema>,
  ) {}

  async status(userId: string): Promise<PolicyStatusDto> {
    const { policyAcceptances } = schema;
    const current = Object.values(PolicyType).map((type) => ({
      type,
      version: CURRENT_POLICIES[type],
    }));
    const rows = await this.db
      .select({
        type: policyAcceptances.type,
        acceptedAt: policyAcceptances.acceptedAt,
      })
      .from(policyAcceptances)
      .where(
        and(
          eq(policyAcceptances.userId, userId),
          or(
            ...current.map(({ type, version }) =>
              and(
                eq(policyAcceptances.type, type),
                eq(policyAcceptances.version, version),
              ),
            ),
          ),
        ),
      );
    const acceptedAt = new Map(
      rows.map((row) => [row.type, row.acceptedAt.toISOString()]),
    );
    return {
      policies: current.map((policy) => ({
        ...policy,
        acceptedAt: acceptedAt.get(policy.type) ?? null,
      })),
    };
  }

  async accept(
    userId: string,
    policies: PolicyVersionDto[],
  ): Promise<AcceptPoliciesRpcResult> {
    if (
      policies.some(({ type, version }) => CURRENT_POLICIES[type] !== version)
    ) {
      return { outcome: "version_changed", status: await this.status(userId) };
    }

    const saved = await this.db.transaction(async (tx) => {
      const [user] = await tx
        .select({ id: schema.users.id })
        .from(schema.users)
        .where(eq(schema.users.id, userId))
        .for("key share");
      if (!user) return false;

      // A consistent order avoids lock inversions for overlapping batches.
      const rows = [...policies]
        .sort((left, right) => left.type.localeCompare(right.type))
        .map(({ type, version }) => ({ userId, type, version }));
      await tx
        .insert(schema.policyAcceptances)
        .values(rows)
        .onConflictDoNothing();
      return true;
    });

    if (!saved) return { outcome: "profile_pending" };
    return { outcome: "accepted", status: await this.status(userId) };
  }
}
