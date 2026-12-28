/**
 * The monitoring worker's data access.
 *
 * The worker is the only component that reads across tenants, so it uses the
 * privileged `adminDb` client. It never serves data over HTTP — the web app
 * reads through the user-scoped client, where RLS applies.
 *
 * Every function here is only called from the worker process.
 */

import "server-only";

import { and, desc, eq, lte, or, sql } from "drizzle-orm";

import { adminDb } from "@/lib/db";
import {
  incidents,
  monitoringChecks,
  monitoringConfigs,
  websites,
} from "@/lib/db/schema";
import {
  decideIncidentAction,
  type IncidentAction,
} from "@/lib/monitoring/incidents";
import type {
  CheckOutcome,
  DueWebsite,
  WebsiteStatus,
} from "@/lib/monitoring/types";

/**
 * The maximum number of websites claimed in one batch.
 */
export const MAX_BATCH_SIZE = 500;

type AdminDb = NonNullable<typeof adminDb>;

/**
 * Throws when the privileged client is not configured.
 *
 * The worker must never fall back to the user-scoped client: it has no user
 * to scope to.
 */
function requireAdminDb(): AdminDb {
  if (!adminDb) {
    throw new Error(
      "DATABASE_ADMIN_URL is not set. The monitoring worker needs the privileged connection.",
    );
  }
  return adminDb;
}

/**
 * Selects the websites that are due for a check.
 *
 * A website is due when its last check is older than its interval, or when
 * it has never been checked. Monitoring-disabled websites are skipped.
 */
export async function claimDueWebsites(
  limit = MAX_BATCH_SIZE,
): Promise<DueWebsite[]> {
  const db = requireAdminDb();

  // The last check time per website, so the due-window can be evaluated in
  // SQL instead of in JavaScript.
  const lastChecks = db
    .select({
      websiteId: monitoringChecks.websiteId,
      checkedAt: sql<Date>`max(${monitoringChecks.checkedAt})`.as("checkedAt"),
    })
    .from(monitoringChecks)
    .groupBy(monitoringChecks.websiteId)
    .as("last_checks");

  const rows = await db
    .select({
      website: websites,
      config: monitoringConfigs,
      lastCheckedAt: lastChecks.checkedAt,
    })
    .from(websites)
    .innerJoin(monitoringConfigs, eq(monitoringConfigs.websiteId, websites.id))
    .leftJoin(lastChecks, eq(lastChecks.websiteId, websites.id))
    .where(eq(websites.monitoringEnabled, true))
    .orderBy(sql`${lastChecks.checkedAt} asc nulls first`)
    .limit(limit);

  const now = Date.now();

  return rows
    .map((row) => ({
      id: row.website.id,
      userId: row.website.userId,
      name: row.website.name,
      url: row.website.url,
      host: row.website.host,
      monitoringEnabled: row.website.monitoringEnabled,
      lastCheckedAt: row.lastCheckedAt,
      settings: {
        intervalSeconds: row.config.intervalSeconds,
        timeoutMs: row.config.timeoutMs,
        failureThreshold: row.config.failureThreshold,
        recoveryThreshold: row.config.recoveryThreshold,
        expectedStatusCodes: row.config.expectedStatusCodes,
        followRedirects: row.config.followRedirects,
        sslEnabled: row.config.sslEnabled,
      },
    }))
    .filter((candidate) => isDue(candidate, now));
}

/**
 * True when the website's interval has elapsed since the last check.
 */
function isDue(candidate: DueWebsite, now: number): boolean {
  if (!candidate.lastCheckedAt) return true;

  // The aggregate may come back as a string, depending on the driver.
  const lastChecked =
    candidate.lastCheckedAt instanceof Date
      ? candidate.lastCheckedAt
      : new Date(candidate.lastCheckedAt);

  if (Number.isNaN(lastChecked.getTime())) return true;

  const elapsedSeconds = (now - lastChecked.getTime()) / 1000;
  return elapsedSeconds >= candidate.settings.intervalSeconds;
}

/**
 * The result of persisting one check.
 */
export type PersistedCheck = {
  checkId: string;
  websiteId: string;
  /** What happened to the website's incidents for this check. */
  incidentAction: IncidentAction;
};

/**
 * Writes the check row and updates the website's counters.
 *
 * Both happen in one transaction so the counters can never disagree with the
 * history.
 */
export async function persistCheck(input: {
  websiteId: string;
  outcome: CheckOutcome;
  httpStatus: number | null;
  responseTimeMs: number | null;
  errorClass: string | null;
  sslValid: boolean | null;
  sslValidTo: Date | null;
  sslIssuer: string | null;
  /** The status the website should now show. */
  status: WebsiteStatus;
  /** Whether this outcome counted towards the failure threshold. */
  countsAsFailure: boolean;
  /** Whether this outcome counted towards the recovery threshold. */
  countsAsSuccess: boolean;
  failureThreshold: number;
  recoveryThreshold: number;
}): Promise<PersistedCheck> {
  const db = requireAdminDb();

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(websites)
      .where(eq(websites.id, input.websiteId))
      .limit(1);

    const previousFailures = existing?.consecutiveFailures ?? 0;
    const previousSuccesses = existing?.consecutiveSuccesses ?? 0;

    const consecutiveFailures = input.countsAsFailure
      ? previousFailures + 1
      : 0;
    const consecutiveSuccesses = input.countsAsSuccess
      ? previousSuccesses + 1
      : 0;

    // The status only flips to `down` once the failure threshold is met, so a
    // single blip never raises an alarm. The same rule applies to recovery:
    // a site that was down stays down until enough good checks confirm it
    // is back.
    const confirmedDown =
      input.status === "down" &&
      consecutiveFailures >= input.failureThreshold;
    const confirmedUp =
      input.status === "operational" &&
      consecutiveSuccesses >= input.recoveryThreshold;

    let status: WebsiteStatus;
    if (input.status === "down") {
      status = confirmedDown ? "down" : "degraded";
    } else if (input.status === "operational") {
      status = confirmedUp ? "operational" : existing?.status ?? "operational";
    } else {
      status = input.status;
    }

    const [check] = await tx
      .insert(monitoringChecks)
      .values({
        websiteId: input.websiteId,
        checkedAt: new Date(),
        httpStatus: input.httpStatus,
        responseTimeMs: input.responseTimeMs,
        errorClass: input.errorClass as never,
        result: input.outcome,
        sslValid: input.sslValid,
        sslValidTo: input.sslValidTo,
        sslIssuer: input.sslIssuer,
      })
      .returning({ id: monitoringChecks.id });

    await tx
      .update(websites)
      .set({
        status,
        consecutiveFailures,
        consecutiveSuccesses,
        lastCheckedAt: new Date(),
        lastStatusChangeAt:
          existing?.status === status ? existing.lastStatusChangeAt : new Date(),
        lastResponseTimeMs: input.responseTimeMs,
        lastHttpStatus: input.httpStatus,
        lastErrorClass: input.errorClass as never,
        updatedAt: new Date(),
      })
      .where(eq(websites.id, input.websiteId));

    // Incidents are decided from the same counters, in the same transaction,
    // so a check, its status change and its incident can never disagree.
    const [openIncident] = await tx
      .select()
      .from(incidents)
      .where(
        and(
          eq(incidents.websiteId, input.websiteId),
          eq(incidents.status, "open"),
        ),
      )
      .limit(1);

    const decided = decideIncidentAction({
      nextStatus: status,
      countsAsFailure: input.countsAsFailure,
      countsAsSuccess: input.countsAsSuccess,
      consecutiveFailures,
      consecutiveSuccesses,
      failureThreshold: input.failureThreshold,
      recoveryThreshold: input.recoveryThreshold,
      hasOpenIncident: Boolean(openIncident),
    });

    let incidentAction = decided;
    const now = new Date();

    if (decided === "open") {
      const inserted = await tx
        .insert(incidents)
        .values({
          websiteId: input.websiteId,
          status: "open",
          triggerType: "down",
          startedAt: now,
          cause: input.errorClass,
          failedCheckCount: consecutiveFailures,
        })
        // The partial unique index allows one open incident per website; if
        // another worker opened one first, fold into that one instead.
        .onConflictDoNothing()
        .returning({ id: incidents.id });

      if (inserted.length === 0) {
        incidentAction = "increment";
        await tx
          .update(incidents)
          .set({ failedCheckCount: consecutiveFailures, cause: input.errorClass })
          .where(
            and(
              eq(incidents.websiteId, input.websiteId),
              eq(incidents.status, "open"),
            ),
          );
      }
    } else if (decided === "increment" && openIncident) {
      await tx
        .update(incidents)
        .set({ failedCheckCount: consecutiveFailures, cause: input.errorClass })
        .where(eq(incidents.id, openIncident.id));
    } else if (decided === "resolve" && openIncident) {
      await tx
        .update(incidents)
        .set({
          status: "resolved",
          resolvedAt: now,
          durationSeconds: Math.max(
            0,
            Math.round((now.getTime() - openIncident.startedAt.getTime()) / 1000),
          ),
        })
        .where(eq(incidents.id, openIncident.id));
    }

    return { checkId: check.id, websiteId: input.websiteId, incidentAction };
  });
}

/**
 * Marks a website as paused.
 *
 * Used when monitoring is switched off between the batch claim and the
 * check.
 */
export async function markPaused(websiteId: string): Promise<void> {
  const db = requireAdminDb();
  await db
    .update(websites)
    .set({ status: "paused", updatedAt: new Date() })
    .where(
      and(eq(websites.id, websiteId), eq(websites.monitoringEnabled, false)),
    );
}

/**
 * The most recent checks for a set of websites.
 *
 * Used by the dashboard and the website detail page.
 */
export async function recentChecks(
  websiteId: string,
  limit = 100,
) {
  const db = requireAdminDb();
  return db
    .select()
    .from(monitoringChecks)
    .where(eq(monitoringChecks.websiteId, websiteId))
    .orderBy(desc(monitoringChecks.checkedAt))
    .limit(limit);
}

/**
 * A website whose certificate is expired or expiring soon.
 */
export type ExpiringSsl = {
  websiteId: string;
  userId: string;
  name: string;
  sslValidTo: Date | null;
};

/**
 * The websites whose latest certificate is expired or expires within
 * `withinDays`.
 *
 * This is the detection half of SSL expiry warnings. Delivery (email) is
 * Phase 8; the worker calls this each cycle so a new warning is raised as
 * soon as a certificate enters the window.
 */
export async function findExpiringSsl(
  withinDays = Number(process.env.SSL_EXPIRY_WARNING_DAYS ?? 14),
  limit = MAX_BATCH_SIZE,
): Promise<ExpiringSsl[]> {
  const db = requireAdminDb();
  const horizon = new Date(Date.now() + withinDays * 24 * 60 * 60 * 1000);

  const latest = db
    .select({
      websiteId: monitoringChecks.websiteId,
      checkedAt: sql<Date>`max(${monitoringChecks.checkedAt})`.as("checkedAt"),
    })
    .from(monitoringChecks)
    .groupBy(monitoringChecks.websiteId)
    .as("latest_ssl");

  return db
    .select({
      websiteId: websites.id,
      userId: websites.userId,
      name: websites.name,
      sslValidTo: monitoringChecks.sslValidTo,
    })
    .from(websites)
    .innerJoin(monitoringConfigs, eq(monitoringConfigs.websiteId, websites.id))
    .innerJoin(latest, eq(latest.websiteId, websites.id))
    .innerJoin(
      monitoringChecks,
      and(
        eq(monitoringChecks.websiteId, latest.websiteId),
        eq(monitoringChecks.checkedAt, latest.checkedAt),
      ),
    )
    .where(
      and(
        eq(websites.monitoringEnabled, true),
        eq(monitoringConfigs.sslEnabled, true),
        sql`${monitoringChecks.sslValidTo} is not null`,
        lte(monitoringChecks.sslValidTo, horizon),
      ),
    )
    .limit(limit);
}

/**
 * The websites whose checks are older than the retention window.
 *
 * The cleanup job deletes them in batches.
 */
export async function findExpiredChecks(
  olderThan: Date,
  limit = 10_000,
): Promise<string[]> {
  const db = requireAdminDb();
  const rows = await db
    .select({ id: monitoringChecks.id })
    .from(monitoringChecks)
    .where(
      or(
        lte(monitoringChecks.checkedAt, olderThan),
        sql`${monitoringChecks.checkedAt} <= ${olderThan}`,
      ),
    )
    .limit(limit);

  return rows.map((row) => row.id);
}
