import { AlertTriangle } from "lucide-react";

import { RefreshButton } from "@/components/app/refresh-button";
import {
  IncidentList,
  type IncidentRow,
} from "@/components/incidents/incident-list";
import { Card, CardContent } from "@/components/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { requireUser } from "@/lib/db/session";
import { listIncidents } from "@/lib/db/queries/incidents";

export const dynamic = "force-dynamic";

export default async function IncidentsPage() {
  const user = await requireUser();
  const incidents = await listIncidents(user.id, { limit: 200 });

  const openCount = incidents.filter(
    (incident) => incident.status === "open",
  ).length;

  const rows: IncidentRow[] = incidents.map((incident) => ({
    id: incident.id,
    status: incident.status,
    startedAt: incident.startedAt,
    resolvedAt: incident.resolvedAt,
    durationSeconds: incident.durationSeconds,
    cause: incident.cause,
    websiteName: incident.websiteName,
  }));

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Incidents</h1>
          <p className="text-sm text-muted-foreground">
            {incidents.length === 0
              ? "No incidents have been recorded."
              : `${incidents.length} total, ${openCount} open.`}
          </p>
        </div>
        <RefreshButton />
      </div>

      {incidents.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <AlertTriangle className="size-5" />
            </EmptyMedia>
            <EmptyTitle>No incidents yet</EmptyTitle>
            <EmptyDescription>
              When a site stays down past its failure threshold, an incident is
              opened here and resolved once it recovers.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <Card>
          <CardContent>
            <IncidentList incidents={rows} showWebsite />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
