import "server-only";

import { and, desc, eq, sql } from "drizzle-orm";

import { withUser, type Tx } from "@/lib/db";
import { auditLogs, incidents, monitoringConfigs, websites } from "@/lib/db/schema";
import type { AuditLog, MonitoringConfig, Website } from "@/lib/db/schema";
import { WebsiteWriteError } from "@/lib/errors";
import {
  checkInterval,
  checkWebsiteLimit,
  resolveUserPlan,
} from "@/lib/plan-limits";
import { applyUrlPolicy } from "@/lib/security/url-policy";

/**
 * Website data access.
 *
 * Every function runs inside `withUser`, which pins the caller's identity so
 * the RLS policies scope the rows even if a filter here were removed. A
 * resource owned by another user is reported as "not found" rather than
 * "forbidden", so ownership cannot be probed.
 */

/** The action names written to the audit trail. */
export const AUDIT_ACTIONS = {
  created: "website.created",
  updated: "website.updated",
  deleted: "website.deleted",
  monitoringToggled: "website.monitoring_toggled",
} as const;

export type WebsiteWithConfig = Website & {
  config: MonitoringConfig | null;
};

export type CreateWebsiteInput = {
  name: string;
  url: string;
  intervalSeconds?: number;
};

export type UpdateWebsiteInput = {
  name?: string;
  url?: string;
  monitoringEnabled?: boolean;
  intervalSeconds?: number;
  timeoutMs?: number;
  failureThreshold?: number;
  recoveryThreshold?: number;
  sslEnabled?: boolean;
};

/**
 * Writes an audit row.
 *
 * Audit rows are append-only and scoped to the same user as the action.
 */
async function recordAudit(
  tx: Tx,
  entry: {
    userId: string;
    action: string;
    entityType: string;
    entityId: string;
    metadata?: Record<string, unknown>;
  },
) {
  await tx.insert(auditLogs).values({
    userId: entry.userId,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    metadata: entry.metadata ?? {},
  });
}

/**
 * Lists the caller's websites, newest first, with their monitoring config.
 */
export async function listWebsitesWithConfig(
  userId: string,
): Promise<WebsiteWithConfig[]> {
  return withUser(userId, async (tx) => {
    const rows = await tx
      .select({ website: websites, config: monitoringConfigs })
      .from(websites)
      .leftJoin(monitoringConfigs, eq(monitoringConfigs.websiteId, websites.id))
      .orderBy(desc(websites.createdAt));

    return rows.map((row) => ({ ...row.website, config: row.config }));
  });
}

/**
 * Counts the websites the caller owns.
 */
export async function countWebsites(userId: string): Promise<number> {
  return withUser(userId, async (tx) => {
    const [row] = await tx
      .select({ total: sql<number>`count(*)::int` })
      .from(websites);
    return row?.total ?? 0;
  });
}

/**
 * Fetches one website owned by the caller, with its monitoring config.
 *
 * @returns the website, or null when it does not exist or belongs to another
 * user.
 */
export async function getWebsite(
  userId: string,
  websiteId: string,
): Promise<WebsiteWithConfig | null> {
  return withUser(userId, async (tx) => {
    const [row] = await tx
      .select({ website: websites, config: monitoringConfigs })
      .from(websites)
      .leftJoin(monitoringConfigs, eq(monitoringConfigs.websiteId, websites.id))
      .where(eq(websites.id, websiteId))
      .limit(1);

    if (!row) return null;
    return { ...row.website, config: row.config };
  });
}

/**
 * Creates a monitored website together with its monitoring config.
 *
 * The plan limit is checked in the same transaction that writes the row, so
 * two concurrent requests cannot both slip past the limit.
 *
 * @throws WebsiteWriteError when the limit is reached or the URL is a
 * duplicate of one the caller already monitors.
 */
export async function createWebsite(
  userId: string,
  input: CreateWebsiteInput,
): Promise<WebsiteWithConfig> {
  const policy = applyUrlPolicy(input.url);
  if (!policy.ok) {
    throw new WebsiteWriteError("validation_error", policy.reason);
  }

  const plan = await resolveUserPlan(userId);

  return withUser(userId, async (tx) => {
    const [countRow] = await tx
      .select({ total: sql<number>`count(*)::int` })
      .from(websites);

    const limit = checkWebsiteLimit(plan, countRow?.total ?? 0);
    if (!limit.allowed) {
      throw new WebsiteWriteError(limit.code, limit.reason);
    }

    const intervalSeconds = input.intervalSeconds ?? plan.minIntervalSeconds;
    const intervalCheck = checkInterval(plan, intervalSeconds);
    if (!intervalCheck.allowed) {
      throw new WebsiteWriteError(intervalCheck.code, intervalCheck.reason);
    }

    let inserted;
    try {
      [inserted] = await tx
        .insert(websites)
        .values({
          userId,
          name: input.name,
          url: policy.url,
          host: policy.host,
        })
        .returning();
    } catch (error) {
      // The unique index on (user_id, url) is the source of truth for
      // duplicates; the message is written for the user.
      if (isUniqueViolation(error)) {
        throw new WebsiteWriteError(
          "conflict",
          "You already monitor this URL.",
        );
      }
      throw error;
    }

    if (!inserted) {
      throw new WebsiteWriteError(
        "validation_error",
        "The website was not created.",
      );
    }

    const [config] = await tx
      .insert(monitoringConfigs)
      .values({
        websiteId: inserted.id,
        intervalSeconds,
        timeoutMs: 10000,
        failureThreshold: 3,
        recoveryThreshold: 2,
      })
      .returning();

    await recordAudit(tx, {
      userId,
      action: AUDIT_ACTIONS.created,
      entityType: "website",
      entityId: inserted.id,
      metadata: { name: inserted.name, url: inserted.url },
    });

    return { ...inserted, config: config ?? null };
  });
}

/**
 * Updates a website and/or its monitoring config.
 *
 * @throws WebsiteWriteError when the website is not owned by the caller.
 */
export async function updateWebsite(
  userId: string,
  websiteId: string,
  input: UpdateWebsiteInput,
): Promise<WebsiteWithConfig> {
  const plan = await resolveUserPlan(userId);

  const normalisedUrl =
    input.url === undefined ? undefined : applyUrlPolicy(input.url);
  if (normalisedUrl && !normalisedUrl.ok) {
    throw new WebsiteWriteError("validation_error", normalisedUrl.reason);
  }

  if (input.intervalSeconds !== undefined) {
    const intervalCheck = checkInterval(plan, input.intervalSeconds);
    if (!intervalCheck.allowed) {
      throw new WebsiteWriteError(intervalCheck.code, intervalCheck.reason);
    }
  }

  return withUser(userId, async (tx) => {
    const existing = await tx
      .select()
      .from(websites)
      .where(eq(websites.id, websiteId))
      .limit(1);

    const current = existing[0];
    if (!current) {
      throw new WebsiteWriteError("not_found", "That website was not found.");
    }

    const websitePatch: Partial<typeof websites.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (input.name !== undefined) websitePatch.name = input.name;
    if (input.monitoringEnabled !== undefined) {
      websitePatch.monitoringEnabled = input.monitoringEnabled;
    }
    if (normalisedUrl?.ok) {
      websitePatch.url = normalisedUrl.url;
      websitePatch.host = normalisedUrl.host;
    }

    const configPatch: Partial<typeof monitoringConfigs.$inferInsert> = {};
    if (input.intervalSeconds !== undefined) {
      configPatch.intervalSeconds = input.intervalSeconds;
    }
    if (input.timeoutMs !== undefined) configPatch.timeoutMs = input.timeoutMs;
    if (input.failureThreshold !== undefined) {
      configPatch.failureThreshold = input.failureThreshold;
    }
    if (input.recoveryThreshold !== undefined) {
      configPatch.recoveryThreshold = input.recoveryThreshold;
    }
    if (input.sslEnabled !== undefined) configPatch.sslEnabled = input.sslEnabled;

    let updated;
    try {
      [updated] = await tx
        .update(websites)
        .set(websitePatch)
        .where(eq(websites.id, websiteId))
        .returning();
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new WebsiteWriteError(
          "conflict",
          "You already monitor this URL.",
        );
      }
      throw error;
    }

    if (!updated) {
      throw new WebsiteWriteError("not_found", "That website was not found.");
    }

    let config: MonitoringConfig | null = null;

    if (Object.keys(configPatch).length > 0) {
      const [updatedConfig] = await tx
        .update(monitoringConfigs)
        .set({ ...configPatch, updatedAt: new Date() })
        .where(eq(monitoringConfigs.websiteId, websiteId))
        .returning();
      config = updatedConfig ?? null;
    } else {
      const [existingConfig] = await tx
        .select()
        .from(monitoringConfigs)
        .where(eq(monitoringConfigs.websiteId, websiteId))
        .limit(1);
      config = existingConfig ?? null;
    }

    await recordAudit(tx, {
      userId,
      action: AUDIT_ACTIONS.updated,
      entityType: "website",
      entityId: websiteId,
      metadata: { fields: Object.keys(input) },
    });

    return { ...updated, config };
  });
}

/**
 * Enables or disables monitoring for a website.
 *
 * @throws WebsiteWriteError when the website is not owned by the caller.
 */
export async function setWebsiteMonitoringEnabled(
  userId: string,
  websiteId: string,
  monitoringEnabled: boolean,
): Promise<WebsiteWithConfig> {
  return withUser(userId, async (tx) => {
    const [updated] = await tx
      .update(websites)
      .set({ monitoringEnabled, updatedAt: new Date() })
      .where(eq(websites.id, websiteId))
      .returning();

    if (!updated) {
      throw new WebsiteWriteError("not_found", "That website was not found.");
    }

    // Pausing monitoring while an incident is open would leave it dangling;
    // close it at the moment monitoring stops.
    if (!monitoringEnabled) {
      const now = new Date();
      const openIncidents = await tx
        .select()
        .from(incidents)
        .where(
          and(
            eq(incidents.websiteId, websiteId),
            eq(incidents.status, "open"),
          ),
        );

      for (const incident of openIncidents) {
        await tx
          .update(incidents)
          .set({
            status: "resolved",
            resolvedAt: now,
            durationSeconds: Math.max(
              0,
              Math.round((now.getTime() - incident.startedAt.getTime()) / 1000),
            ),
          })
          .where(eq(incidents.id, incident.id));
      }
    }

    await recordAudit(tx, {
      userId,
      action: AUDIT_ACTIONS.monitoringToggled,
      entityType: "website",
      entityId: websiteId,
      metadata: { monitoringEnabled },
    });

    const [config] = await tx
      .select()
      .from(monitoringConfigs)
      .where(eq(monitoringConfigs.websiteId, websiteId))
      .limit(1);

    return { ...updated, config: config ?? null };
  });
}

/**
 * Deletes a website and its dependent rows.
 *
 * @throws WebsiteWriteError when the website is not owned by the caller.
 */
export async function deleteWebsite(
  userId: string,
  websiteId: string,
): Promise<{ id: string; name: string; url: string }> {
  return withUser(userId, async (tx) => {
    const existing = await tx
      .select()
      .from(websites)
      .where(eq(websites.id, websiteId))
      .limit(1);

    const current = existing[0];
    if (!current) {
      throw new WebsiteWriteError("not_found", "That website was not found.");
    }

    await tx.delete(websites).where(eq(websites.id, websiteId));

    await recordAudit(tx, {
      userId,
      action: AUDIT_ACTIONS.deleted,
      entityType: "website",
      entityId: websiteId,
      metadata: { name: current.name, url: current.url },
    });

    return { id: current.id, name: current.name, url: current.url };
  });
}

/**
 * Lists the caller's audit trail, newest first.
 */
export async function listAuditLogs(
  userId: string,
  limit = 50,
): Promise<AuditLog[]> {
  return withUser(userId, async (tx) =>
    tx
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.userId, userId))
      .orderBy(desc(auditLogs.createdAt))
      .limit(limit),
  );
}

/**
 * True when the error is a Postgres unique-constraint violation.
 *
 * Drizzle wraps driver errors, so the Postgres error code is looked up on the
 * error itself and, failing that, along its `cause` chain.
 */
export function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;

  const code = (error as { code?: unknown }).code;
  if (code === "23505") return true;

  const cause = (error as { cause?: unknown }).cause;
  if (cause && cause !== error) return isUniqueViolation(cause);

  return false;
}
