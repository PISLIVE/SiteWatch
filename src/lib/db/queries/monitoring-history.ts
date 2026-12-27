import "server-only";

import { and, desc, eq, gte, sql } from "drizzle-orm";

import { withUser } from "@/lib/db";
import { monitoringChecks, websites } from "@/lib/db/schema";
import type { MonitoringCheck } from "@/lib/db/schema";

/**
 * Read-only monitoring history for the web app.
 *
 * Unlike `queries/monitoring.ts`, which the worker uses with the privileged
 * client, every function here runs inside `withUser`. RLS then scopes the
 * rows to the caller: `monitoring_checks` is readable only through a website
 * the caller owns, so a website id belonging to someone else yields nothing.
 */

export type LatestCheckFields = {
  websiteId: string;
  name: string;
  url: string;
  checkedAt: Date | null;
  sslValid: boolean | null;
  sslValidTo: Date | null;
  sslIssuer: string | null;
};

/**
 * Lists a website's checks, newest first.
 *
 * @param since only checks at or after this time are returned.
 */
export async function listWebsiteChecks(
  userId: string,
  websiteId: string,
  options: { limit?: number; since?: Date } = {},
): Promise<MonitoringCheck[]> {
  const limit = Math.min(Math.max(options.limit ?? 100, 1), 1000);

  return withUser(userId, async (tx) => {
    const filters = [eq(monitoringChecks.websiteId, websiteId)];
    if (options.since) {
      filters.push(gte(monitoringChecks.checkedAt, options.since));
    }

    return tx
      .select()
      .from(monitoringChecks)
      .where(and(...filters))
      .orderBy(desc(monitoringChecks.checkedAt))
      .limit(limit);
  });
}

/**
 * The single most recent check for a website, or null when it has none.
 */
export async function getLatestCheck(
  userId: string,
  websiteId: string,
): Promise<MonitoringCheck | null> {
  return withUser(userId, async (tx) => {
    const [row] = await tx
      .select()
      .from(monitoringChecks)
      .where(eq(monitoringChecks.websiteId, websiteId))
      .orderBy(desc(monitoringChecks.checkedAt))
      .limit(1);

    return row ?? null;
  });
}

/**
 * The latest check per website, for every website the caller owns.
 *
 * Used by the dashboard to surface SSL certificates that are expiring. The
 * max-timestamp subquery keeps it to a single round trip regardless of how
 * many websites the caller has.
 */
export async function listLatestChecksByWebsite(
  userId: string,
): Promise<LatestCheckFields[]> {
  return withUser(userId, async (tx) => {
    const latest = tx
      .select({
        websiteId: monitoringChecks.websiteId,
        checkedAt: sql<Date>`max(${monitoringChecks.checkedAt})`.as("checkedAt"),
      })
      .from(monitoringChecks)
      .groupBy(monitoringChecks.websiteId)
      .as("latest_checks");

    return tx
      .select({
        websiteId: websites.id,
        name: websites.name,
        url: websites.url,
        checkedAt: monitoringChecks.checkedAt,
        sslValid: monitoringChecks.sslValid,
        sslValidTo: monitoringChecks.sslValidTo,
        sslIssuer: monitoringChecks.sslIssuer,
      })
      .from(websites)
      .innerJoin(latest, eq(latest.websiteId, websites.id))
      .innerJoin(
        monitoringChecks,
        and(
          eq(monitoringChecks.websiteId, latest.websiteId),
          eq(monitoringChecks.checkedAt, latest.checkedAt),
        ),
      );
  });
}
