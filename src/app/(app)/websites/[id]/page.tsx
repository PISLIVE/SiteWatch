import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { RefreshButton } from "@/components/app/refresh-button";
import { EditWebsiteForm } from "@/components/websites/edit-website-form";
import { WebsiteActions } from "@/components/websites/website-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/db/session";
import { getWebsite } from "@/lib/db/queries/websites";
import { allowedIntervals, formatIntervalSeconds, resolveUserPlan } from "@/lib/plan-limits";

export const dynamic = "force-dynamic";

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
