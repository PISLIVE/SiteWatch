import Link from "next/link";
import { Activity, AlertTriangle, Plus, ShieldAlert } from "lucide-react";

import { RefreshButton } from "@/components/app/refresh-button";
import { StatCard } from "@/components/dashboard/stat-card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { requireUser } from "@/lib/db/session";
import { getDashboardSummary } from "@/lib/db/queries/dashboard";
import { listLatestChecksByWebsite } from "@/lib/db/queries/monitoring-history";
import { listOpenIncidents } from "@/lib/db/queries/incidents";
import { summariseSsl } from "@/lib/monitoring/history";
import { getPlan } from "@/lib/plans";

export const dynamic = "force-dynamic";

const SSL_WARNING_DAYS = Number(process.env.SSL_EXPIRY_WARNING_DAYS ?? 14);

export default async function DashboardPage() {
  const user = await requireUser();
  const [summary, latestChecks, openIncidents] = await Promise.all([
    getDashboardSummary(user.id),
    listLatestChecksByWebsite(user.id),
    listOpenIncidents(user.id),
  ]);

  const now = new Date();
  const sslWarnings = latestChecks
    .map((check) => ({
      websiteId: check.websiteId,
      name: check.name,
      summary: summariseSsl(check, now, SSL_WARNING_DAYS),
    }))
    .filter(
      (row) =>
        row.summary.status === "expiring" ||
        row.summary.status === "expired" ||
        row.summary.status === "invalid",
    );

  const plan = getPlan("free");
  const remaining =
    plan.websiteLimit === null
      ? null
      : Math.max(0, plan.websiteLimit - summary.total);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
          <p className="text-sm text-muted-foreground">
            {summary.total === 0
              ? "Add a website to start monitoring it."
              : `${summary.total} of ${plan.websiteLimit ?? "unlimited"} websites monitored on the ${plan.label} plan.`}
          </p>
        </div>

        <RefreshButton />
      </div>

      <section
        aria-label="Monitoring summary"
        className="grid grid-cols-2 gap-4 lg:grid-cols-4"
      >
        <StatCard label="Websites" value={summary.total} />
        <StatCard
          label="Operational"
          value={summary.byStatus.operational}
          tone="positive"
        />
        <StatCard
          label="Degraded"
          value={summary.byStatus.degraded}
          tone={summary.byStatus.degraded > 0 ? "warning" : "default"}
        />
        <StatCard
          label="Down"
          value={summary.byStatus.down}
          tone={summary.byStatus.down > 0 ? "danger" : "default"}
        />
      </section>

      {openIncidents.length > 0 ? (
        <Alert variant="destructive">
          <AlertTriangle />
          <AlertTitle>
            {openIncidents.length}{" "}
            {openIncidents.length === 1 ? "active incident" : "active incidents"}
          </AlertTitle>
          <AlertDescription>
            <ul className="space-y-1">
              {openIncidents.map((incident) => (
                <li key={incident.id}>
                  <Link
                    href={`/websites/${incident.websiteId}`}
                    className="font-medium underline-offset-4 hover:underline"
                  >
                    {incident.websiteName}
                  </Link>{" "}
                  — down since{" "}
                  {incident.startedAt.toLocaleString(undefined, {
                    month: "short",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}

      {sslWarnings.length > 0 ? (
        <Alert variant="destructive">
          <ShieldAlert />
          <AlertTitle>
            {sslWarnings.length}{" "}
            {sslWarnings.length === 1 ? "certificate needs" : "certificates need"}{" "}
            attention
          </AlertTitle>
          <AlertDescription>
            <ul className="space-y-1">
              {sslWarnings.map((row) => (
                <li key={row.websiteId}>
                  <Link
                    href={`/websites/${row.websiteId}`}
                    className="font-medium underline-offset-4 hover:underline"
                  >
                    {row.name}
                  </Link>{" "}
                  —{" "}
                  {row.summary.status === "expired"
                    ? "certificate expired"
                    : row.summary.status === "invalid"
                      ? "certificate not trusted"
                      : `expires in ${row.summary.daysRemaining} ${
                          row.summary.daysRemaining === 1 ? "day" : "days"
                        }`}
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-sm font-medium text-muted-foreground">
            Recent websites
          </h2>
          {remaining !== null && remaining > 0 ? (
            <p className="text-xs text-muted-foreground">
              {remaining} {remaining === 1 ? "slot" : "slots"} left on the{" "}
              {plan.label} plan
            </p>
          ) : null}
        </div>

        {summary.recentWebsites.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Activity className="size-5" />
              </EmptyMedia>
              <EmptyTitle>No websites yet</EmptyTitle>
              <EmptyDescription>
                Add the URL of a site you rely on. SiteWatch checks it
                automatically and emails you when it goes down or recovers.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button asChild>
                <Link href="/websites">
                  <Plus className="size-4" />
                  Add a website
                </Link>
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <ul className="divide-y rounded-lg border">
            {summary.recentWebsites.map((website) => (
              <li
                key={website.id}
                className="flex items-center justify-between gap-4 p-4"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{website.name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {website.url}
                  </p>
                </div>
                <span className="shrink-0 text-xs capitalize text-muted-foreground">
                  {website.status}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
