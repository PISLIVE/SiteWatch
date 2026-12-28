import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";

/**
 * The fields the incident table renders. Kept structural so the same
 * component serves the global history page and the per-website card.
 */
export type IncidentRow = {
  id: string;
  status: "open" | "resolved";
  startedAt: Date;
  resolvedAt: Date | null;
  durationSeconds: number | null;
  cause: string | null;
  websiteName?: string;
};

function formatDateTime(value: Date): string {
  return value.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDuration(seconds: number | null): string {
  if (seconds === null) return "ongoing";
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h`;
}

/**
 * A table of incidents, newest first.
 */
export function IncidentList({
  incidents,
  showWebsite = false,
}: {
  incidents: IncidentRow[];
  showWebsite?: boolean;
}) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {showWebsite ? <TableHead>Website</TableHead> : null}
          <TableHead>Started</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Duration</TableHead>
          <TableHead>Cause</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {incidents.map((incident) => (
          <TableRow key={incident.id}>
            {showWebsite ? (
              <TableCell className="font-medium">
                {incident.websiteName ?? "—"}
              </TableCell>
            ) : null}
            <TableCell className="whitespace-nowrap text-muted-foreground">
              {formatDateTime(incident.startedAt)}
            </TableCell>
            <TableCell>
              <Badge
                variant={incident.status === "open" ? "destructive" : "outline"}
              >
                {incident.status}
              </Badge>
            </TableCell>
            <TableCell className="whitespace-nowrap">
              {formatDuration(incident.durationSeconds)}
            </TableCell>
            <TableCell className="text-xs text-muted-foreground">
              {incident.cause ?? "—"}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
