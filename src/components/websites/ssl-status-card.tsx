import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { SslStatus, SslSummary } from "@/lib/monitoring/history";

const STATUS_LABEL: Record<SslStatus, string> = {
  ok: "Valid",
  expiring: "Expiring soon",
  expired: "Expired",
  invalid: "Invalid certificate",
  none: "No certificate data",
};

const STATUS_VARIANT: Record<
  SslStatus,
  "outline" | "secondary" | "destructive"
> = {
  ok: "outline",
  expiring: "secondary",
  expired: "destructive",
  invalid: "destructive",
  none: "secondary",
};

function formatDate(value: Date | null): string {
  if (!value) return "—";
  return value.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function countdown(summary: SslSummary): string {
  if (summary.daysRemaining === null) return "—";
  const days = summary.daysRemaining;
  if (days < 0) {
    const ago = Math.abs(days);
    return `expired ${ago} ${ago === 1 ? "day" : "days"} ago`;
  }
  if (days === 0) return "expires today";
  return `${days} ${days === 1 ? "day" : "days"} left`;
}

/**
 * SSL certificate state for one website, with an expiry countdown.
 */
export function SslStatusCard({ summary }: { summary: SslSummary }) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle>SSL certificate</CardTitle>
        <Badge variant={STATUS_VARIANT[summary.status]}>
          {STATUS_LABEL[summary.status]}
        </Badge>
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-2 gap-4 text-sm">
          <div className="space-y-1">
            <dt className="text-xs text-muted-foreground">Issuer</dt>
            <dd className="truncate" title={summary.issuer ?? undefined}>
              {summary.issuer ?? "—"}
            </dd>
          </div>
          <div className="space-y-1">
            <dt className="text-xs text-muted-foreground">Expires</dt>
            <dd>{formatDate(summary.validTo)}</dd>
          </div>
          <div className="space-y-1">
            <dt className="text-xs text-muted-foreground">Countdown</dt>
            <dd
              className={
                summary.status === "expired" || summary.status === "expiring"
                  ? "font-medium text-amber-600 dark:text-amber-400"
                  : undefined
              }
            >
              {countdown(summary)}
            </dd>
          </div>
          <div className="space-y-1">
            <dt className="text-xs text-muted-foreground">Verified</dt>
            <dd>
              {summary.valid === null
                ? "—"
                : summary.valid
                  ? "Yes"
                  : "No (chain not trusted)"}
            </dd>
          </div>
        </dl>
      </CardContent>
    </Card>
  );
}
