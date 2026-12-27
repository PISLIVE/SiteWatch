import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import type { MonitoringCheck } from "@/lib/db/schema";

const RESULT_VARIANT = {
  up: "outline",
  degraded: "secondary",
  down: "destructive",
} as const;

function formatTime(value: Date): string {
  return value.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * A compact table of the most recent checks for one website.
 */
export function RecentChecksTable({ checks }: { checks: MonitoringCheck[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Checked</TableHead>
          <TableHead>Result</TableHead>
          <TableHead className="text-right">HTTP</TableHead>
          <TableHead className="text-right">Response</TableHead>
          <TableHead>Error</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {checks.map((check) => (
          <TableRow key={check.id}>
            <TableCell className="whitespace-nowrap text-muted-foreground">
              {formatTime(check.checkedAt)}
            </TableCell>
            <TableCell>
              <Badge variant={RESULT_VARIANT[check.result]}>
                {check.result}
              </Badge>
            </TableCell>
            <TableCell className="text-right tabular-nums">
              {check.httpStatus ?? "—"}
            </TableCell>
            <TableCell className="text-right tabular-nums">
              {check.responseTimeMs === null ? "—" : `${check.responseTimeMs} ms`}
            </TableCell>
            <TableCell className="text-xs text-muted-foreground">
              {check.errorClass ?? "—"}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
