import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { AddWebsiteForm } from "@/components/websites/add-website-form";
import { Button } from "@/components/ui/button";
import { requireUser } from "@/lib/db/session";
import { countWebsites } from "@/lib/db/queries/websites";
import {
  allowedIntervals,
  checkWebsiteLimit,
  formatIntervalSeconds,
  resolveUserPlan,
} from "@/lib/plan-limits";

export const dynamic = "force-dynamic";

export default async function NewWebsitePage() {
  const user = await requireUser();
  const [plan, currentCount] = await Promise.all([
    resolveUserPlan(user.id),
    countWebsites(user.id),
  ]);

  const limit = checkWebsiteLimit(plan, currentCount);
  const intervals = allowedIntervals(plan).map((seconds) => ({
    seconds,
    label: `Every ${formatIntervalSeconds(seconds)}`,
  }));

  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <Button asChild variant="ghost" size="sm" className="-ml-2">
          <Link href="/websites">
            <ArrowLeft className="size-4" />
            Websites
          </Link>
        </Button>
        <h1 className="text-2xl font-semibold tracking-tight">Add website</h1>
        <p className="text-sm text-muted-foreground">
          Give SiteWatch the address it should check. Private and internal
          addresses are refused.
        </p>
      </div>

      {limit.allowed ? (
        <div className="max-w-xl">
          <AddWebsiteForm
            intervals={intervals}
            defaultIntervalSeconds={plan.minIntervalSeconds}
          />
        </div>
      ) : (
        <div className="max-w-xl space-y-4 rounded-lg border p-6">
          <h2 className="text-base font-medium">Website limit reached</h2>
          <p className="text-sm text-muted-foreground">{limit.reason}</p>
          <Button asChild variant="outline">
            <Link href="/websites">Back to websites</Link>
          </Button>
        </div>
      )}
    </div>
  );
}
