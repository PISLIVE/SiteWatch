import Link from "next/link";
import { Globe } from "lucide-react";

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

export const dynamic = "force-dynamic";

export default async function WebsitesPage() {
  const user = await requireUser();
  const websites = await listWebsites(user.id);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Websites</h1>
          <p className="text-sm text-muted-foreground">
            The sites SiteWatch checks for you.
          </p>
        </div>
        <Button disabled title="Adding websites ships in the next release">
          Add website
        </Button>
      </div>

      {websites.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Globe className="size-5" />
            </EmptyMedia>
            <EmptyTitle>Nothing monitored yet</EmptyTitle>
            <EmptyDescription>
              Add your first website and SiteWatch will check it every few
              minutes, then email you if it goes down.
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
    </div>
  );
}
