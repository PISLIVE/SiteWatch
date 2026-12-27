import Link from "next/link";
import { Globe } from "lucide-react";

import { RefreshButton } from "@/components/app/refresh-button";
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
import { listWebsites } from "@/lib/db/queries/dashboard";
import { getPlan } from "@/lib/plans";

export const dynamic = "force-dynamic";

export default async function WebsitesPage() {
  const user = await requireUser();
  const websites = await listWebsites(user.id);

  const plan = getPlan("free");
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
          <Button disabled title="Adding websites ships in the next release">
            Add website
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
            <Button asChild variant="outline">
              <Link href="/dashboard">Back to dashboard</Link>
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <ul className="divide-y rounded-lg border">
          {websites.map((website) => (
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

      {remaining !== null && remaining > 0 ? (
        <p className="text-xs text-muted-foreground">
          {remaining} {remaining === 1 ? "slot" : "slots"} left on the{" "}
          {plan.label} plan.
        </p>
      ) : null}
    </div>
  );
}
