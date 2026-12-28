import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, ArrowLeft } from "lucide-react";

import { RefreshButton } from "@/components/app/refresh-button";
import { IncidentList } from "@/components/incidents/incident-list";
import { EditWebsiteForm } from "@/components/websites/edit-website-form";
import { WebsiteActions } from "@/components/websites/website-actions";
import { RecentChecksTable } from "@/components/websites/recent-checks-table";
import { ResponseTimeChart } from "@/components/websites/response-time-chart";
import { SslStatusCard } from "@/components/websites/ssl-status-card";
import { UptimeSummaryCards } from "@/components/websites/uptime-summary";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/db/session";
import { getWebsite } from "@/lib/db/queries/websites";
import {
  getLatestCheck,
  listWebsiteChecks,
} from "@/lib/db/queries/monitoring-history";
import { listWebsiteIncidents } from "@/lib/db/queries/incidents";
import {
  buildResponseSeries,
  summariseSsl,
  summariseUptime,
} from "@/lib/monitoring/history";
import { allowedIntervals, formatIntervalSeconds, resolveUserPlan } from "@/lib/plan-limits";

export const dynamic = "force-dynamic";

const DAY_MS = 24 * 60 * 60 * 1000;
const SSL_WARNING_DAYS = Number(process.env.SSL_EXPIRY_WARNING_DAYS ?? 14);

type PageProps = {
  params: Promise<{ id: string }>;
};

const STATUS_VARIANT = {
  operational: "outline",
  degraded: "secondary",
  down: "destructive",
  unknown: "secondary",
  paused: "secondary",
} as const;

export default async function WebsiteDetailPage({ params }: PageProps) {
  const user = await requireUser();
  const { id } = await params;

  const website = await getWebsite(user.id, id);
  if (!website) notFound();

  const plan = await resolveUserPlan(user.id);
  const config = website.config;

  const intervalSeconds = config?.intervalSeconds ?? plan.minIntervalSeconds;
  const intervalList = allowedIntervals(plan);
  if (!intervalList.includes(intervalSeconds)) {
    intervalList.push(intervalSeconds);
    intervalList.sort((a, b) => a - b);
  }

  const now = new Date();
  const since = new Date(now.getTime() - plan.retentionDays * DAY_MS);
  const [checks, latest, incidents] = await Promise.all([
    listWebsiteChecks(user.id, id, { since, limit: 500 }),
    getLatestCheck(user.id, id),
    listWebsiteIncidents(user.id, id),
  ]);

  const uptime = summariseUptime(checks);
  const series = buildResponseSeries(checks, 60);
  const ssl = summariseSsl(latest, now, SSL_WARNING_DAYS);
  const recentChecks = checks.slice(0, 20);
  const openIncident = incidents.find((incident) => incident.status === "open");

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <Button asChild variant="ghost" size="sm" className="-ml-2">
            <Link href="/websites">
              <ArrowLeft className="size-4" />
              Websites
            </Link>
          </Button>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">
              {website.name}
            </h1>
            <Badge variant={STATUS_VARIANT[website.status]}>
              {website.monitoringEnabled ? website.status : "paused"}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground break-all">
            {website.url}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <RefreshButton />
          <WebsiteActions
            id={website.id}
            name={website.name}
            monitoringEnabled={website.monitoringEnabled}
          />
        </div>
      </div>

      <UptimeSummaryCards summary={uptime} />

      {openIncident ? (
        <Alert variant="destructive">
          <AlertTriangle />
          <AlertTitle>Active incident</AlertTitle>
          <AlertDescription>
            Down since{" "}
            {openIncident.startedAt.toLocaleString(undefined, {
              month: "short",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            })}
            {openIncident.cause ? ` (${openIncident.cause})` : ""}. It resolves
            automatically after {config?.recoveryThreshold ?? 2} good checks.
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Response time</CardTitle>
          </CardHeader>
          <CardContent>
            {series.length === 0 ? (
              <p className="py-12 text-center text-sm text-muted-foreground">
                No response-time data yet. The worker records one sample per
                check.
              </p>
            ) : (
              <ResponseTimeChart points={series} />
            )}
          </CardContent>
        </Card>

        <SslStatusCard summary={ssl} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recent checks</CardTitle>
        </CardHeader>
        <CardContent>
          {recentChecks.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No checks recorded in the last {plan.retentionDays} days.
            </p>
          ) : (
            <RecentChecksTable checks={recentChecks} />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Incidents</CardTitle>
        </CardHeader>
        <CardContent>
          {incidents.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No incidents recorded for this website.
            </p>
          ) : (
            <IncidentList incidents={incidents} />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Monitoring settings</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <div className="space-y-1">
              <dt className="text-xs text-muted-foreground">Check interval</dt>
              <dd>Every {formatIntervalSeconds(intervalSeconds)}</dd>
            </div>
            <div className="space-y-1">
              <dt className="text-xs text-muted-foreground">Timeout</dt>
              <dd>{(config?.timeoutMs ?? 10000) / 1000} seconds</dd>
            </div>
            <div className="space-y-1">
              <dt className="text-xs text-muted-foreground">
                Opens an incident after
              </dt>
              <dd>{config?.failureThreshold ?? 3} failed checks</dd>
            </div>
            <div className="space-y-1">
              <dt className="text-xs text-muted-foreground">
                Closes an incident after
              </dt>
              <dd>{config?.recoveryThreshold ?? 2} good checks</dd>
            </div>
            <div className="space-y-1">
              <dt className="text-xs text-muted-foreground">SSL checks</dt>
              <dd>{config?.sslEnabled === false ? "Off" : "On"}</dd>
            </div>
            <div className="space-y-1">
              <dt className="text-xs text-muted-foreground">Last checked</dt>
              <dd>
                {website.lastCheckedAt
                  ? new Date(website.lastCheckedAt).toLocaleString()
                  : "Not checked yet"}
              </dd>
            </div>
          </dl>

          <div className="max-w-xl border-t pt-6">
            <EditWebsiteForm
              id={website.id}
              name={website.name}
              url={website.url}
              intervalSeconds={intervalSeconds}
              intervals={intervalList.map((seconds) => ({
                seconds,
                label: `Every ${formatIntervalSeconds(seconds)}`,
              }))}
            />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
