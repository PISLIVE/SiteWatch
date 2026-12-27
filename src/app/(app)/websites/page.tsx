import Link from "next/link";
import { Globe, Plus } from "lucide-react";

import { RefreshButton } from "@/components/app/refresh-button";
import { WebsiteActions } from "@/components/websites/website-actions";
import { Badge } from "@/components/ui/badge";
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
import { listWebsitesWithConfig } from "@/lib/db/queries/websites";
import { formatIntervalSeconds, resolveUserPlan } from "@/lib/plan-limits";

export const dynamic = "force-dynamic";

const STATUS_VARIANT = {
  operational: "outline",
  degraded: "secondary",
  down: "destructive",
  unknown: "secondary",
  paused: "secondary",
} as const;

export default async function WebsitesPage() {
  const user = await requireUser();
  const [websites, plan] = await Promise.all([
    listWebsitesWithConfig(user.id),
    resolveUserPlan(user.id),
  ]);

  const remaining =
    plan.websiteLimit === null
      ? null
      : Math.max(0, plan.websiteLimit - websites.length);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Websites</h1>
          <p className="text-sm text-muted-foreground">
            {websites.length === 0
              ? "The sites SiteWatch checks for you."
              : `${websites.length} of ${plan.websiteLimit ?? "unlimited"} websites on the ${plan.label} plan.`}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <RefreshButton />
          <Button asChild>
            <Link href="/websites/new">
              <Plus className="size-4" />
              Add website
            </Link>
          </Button>
        </div>
      </div>

      {websites.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Globe className="size-5" />
            </EmptyMedia>
            <EmptyTitle>Nothing monitored yet</EmptyTitle>
            <EmptyDescription>
              Adding a website opens a form for the URL. SiteWatch then checks
              it every few minutes and emails you if it goes down.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild>
              <Link href="/websites/new">
                <Plus className="size-4" />
                Add a website
              </Link>
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <ul className="divide-y rounded-lg border">
          {websites.map((website) => (
            <li
              key={website.id}
              className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Link
                    href={`/websites/${website.id}`}
                    className="truncate text-sm font-medium hover:underline"
                  >
                    {website.name}
                  </Link>
                  <Badge variant={STATUS_VARIANT[website.status]}>
                    {website.monitoringEnabled ? website.status : "paused"}
                  </Badge>
                </div>
                <p className="truncate text-xs text-muted-foreground">
                  {website.url}
                </p>
                <p className="text-xs text-muted-foreground">
                  {website.config
                    ? `Checked every ${formatIntervalSeconds(website.config.intervalSeconds)}`
                    : "Checked on the default schedule"}
                </p>
              </div>

              <WebsiteActions
                id={website.id}
                name={website.name}
                monitoringEnabled={website.monitoringEnabled}
              />
            </li>
          ))}
        </ul>
      )}

      {remaining !== null ? (
        <p className="text-xs text-muted-foreground">
          {remaining > 0
            ? `${remaining} ${remaining === 1 ? "slot" : "slots"} left on the ${plan.label} plan.`
            : `You are using all ${plan.websiteLimit} ${plan.label} plan slots.`}
        </p>
      ) : null}
    </div>
  );
}
