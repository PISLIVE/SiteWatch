import "server-only";

import { count, desc, eq } from "drizzle-orm";

import { withUser } from "@/lib/db";
import { websites } from "@/lib/db/schema";
import type { Website, WebsiteStatus } from "@/lib/db/schema";

export type DashboardSummary = {
  total: number;
  byStatus: Record<WebsiteStatus, number>;
  averageResponseTimeMs: number | null;
  openIncidents: number;
  recentWebsites: Website[];
};

/**
 * Aggregated dashboard data for one user.
 *
 * Every query runs inside `withUser`, which pins the caller's identity so the
 * RLS policies scope the rows even if this filter were removed.
 */
export async function getDashboardSummary(
  userId: string,
): Promise<DashboardSummary> {
  return withUser(userId, async (tx) => {
    const statusRows = await tx
      .select({ status: websites.status, total: count() })
      .from(websites)
      .groupBy(websites.status);

    const byStatus: Record<WebsiteStatus, number> = {
      operational: 0,
      degraded: 0,
      down: 0,
      unknown: 0,
      paused: 0,
    };

    let total = 0;
    for (const row of statusRows) {
      byStatus[row.status] = row.total;
      total += row.total;
    }

    const recent = await tx
      .select()
      .from(websites)
      .orderBy(desc(websites.createdAt))
      .limit(5);

    return {
      total,
      byStatus,
      averageResponseTimeMs: null,
      openIncidents: 0,
      recentWebsites: recent,
    };
  });
}

export async function listWebsites(userId: string): Promise<Website[]> {
  return withUser(userId, async (tx) =>
    tx.select().from(websites).orderBy(desc(websites.createdAt)),
  );
}

export async function getWebsiteById(
  userId: string,
  websiteId: string,
): Promise<Website | null> {
  return withUser(userId, async (tx) => {
    const [row] = await tx
      .select()
      .from(websites)
      .where(eq(websites.id, websiteId))
      .limit(1);
    return row ?? null;
  });
}
