import { StatCard } from "@/components/dashboard/stat-card";
import type { UptimeSummary } from "@/lib/monitoring/history";

function uptimeTone(
  percent: number | null,
): "default" | "positive" | "warning" | "danger" {
  if (percent === null) return "default";
  if (percent >= 99) return "positive";
  if (percent >= 95) return "warning";
  return "danger";
}

/**
 * Availability and latency figures for the selected retention window.
 */
export function UptimeSummaryCards({ summary }: { summary: UptimeSummary }) {
  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <StatCard
        label="Uptime"
        value={summary.uptimePercent === null ? "—" : `${summary.uptimePercent}%`}
        hint={`${summary.total} ${summary.total === 1 ? "check" : "checks"}`}
        tone={uptimeTone(summary.uptimePercent)}
      />
      <StatCard
        label="Avg response"
        value={
          summary.averageResponseTimeMs === null
            ? "—"
            : `${summary.averageResponseTimeMs} ms`
        }
      />
      <StatCard
        label="Degraded"
        value={summary.degraded}
        tone={summary.degraded > 0 ? "warning" : "default"}
      />
      <StatCard
        label="Down"
        value={summary.down}
        tone={summary.down > 0 ? "danger" : "default"}
      />
    </div>
  );
}
