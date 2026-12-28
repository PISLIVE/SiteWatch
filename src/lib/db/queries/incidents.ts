import "server-only";

import { and, count, desc, eq, type SQL } from "drizzle-orm";

import { withUser } from "@/lib/db";
import { incidents, websites } from "@/lib/db/schema";
import type { Incident } from "@/lib/db/schema";

/**
 * Read-only incident history for the web app.
 *
 * Every function runs inside `withUser`; RLS on `incidents` is scoped through
 * website ownership, so a website id belonging to another user yields nothing.
 * Incidents themselves are produced only by the monitoring worker.
 */

export type IncidentWithWebsite = Incident & {
  websiteName: string;
  websiteUrl: string;
};

export type IncidentStatus = "open" | "resolved";

/**
 * Lists the caller's incidents across all websites, newest first.
 */
export async function listIncidents(
  userId: string,
  options: {
    limit?: number;
    status?: IncidentStatus;
    websiteId?: string;
  } = {},
): Promise<IncidentWithWebsite[]> {
  const limit = Math.min(Math.max(options.limit ?? 100, 1), 500);

  return withUser(userId, async (tx) => {
    const filters: SQL[] = [];
    if (options.status) filters.push(eq(incidents.status, options.status));
    if (options.websiteId) {
      filters.push(eq(incidents.websiteId, options.websiteId));
    }

    return tx
      .select({
        incident: incidents,
        websiteName: websites.name,
        websiteUrl: websites.url,
      })
      .from(incidents)
      .innerJoin(websites, eq(websites.id, incidents.websiteId))
      .where(filters.length > 0 ? and(...filters) : undefined)
      .orderBy(desc(incidents.startedAt))
      .limit(limit)
      .then((rows) =>
        rows.map((row) => ({
          ...row.incident,
          websiteName: row.websiteName,
          websiteUrl: row.websiteUrl,
        })),
      );
  });
}

/**
 * The incident history for one website, newest first.
 */
export async function listWebsiteIncidents(
  userId: string,
  websiteId: string,
  limit = 50,
): Promise<Incident[]> {
  const safeLimit = Math.min(Math.max(limit, 1), 200);

  return withUser(userId, async (tx) =>
    tx
      .select()
      .from(incidents)
      .where(eq(incidents.websiteId, websiteId))
      .orderBy(desc(incidents.startedAt))
      .limit(safeLimit),
  );
}

/**
 * The caller's open incidents, newest first, for active-incident banners.
 */
export async function listOpenIncidents(
  userId: string,
): Promise<IncidentWithWebsite[]> {
  return listIncidents(userId, { status: "open", limit: 100 });
}

/**
 * Counts the caller's open incidents.
 */
export async function countOpenIncidents(userId: string): Promise<number> {
  return withUser(userId, async (tx) => {
    const [row] = await tx
      .select({ total: count() })
      .from(incidents)
      .where(eq(incidents.status, "open"));
    return row?.total ?? 0;
  });
}
