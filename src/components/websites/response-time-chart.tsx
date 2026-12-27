"use client";

import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";

import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import type { ResponsePoint } from "@/lib/monitoring/history";

const chartConfig = {
  responseTimeMs: {
    label: "Response time",
    color: "var(--chart-1, hsl(var(--primary)))",
  },
} satisfies ChartConfig;

function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Response-time history as an area chart.
 *
 * Rendered on the client because Recharts measures its container; the data
 * itself is computed on the server.
 */
export function ResponseTimeChart({ points }: { points: ResponsePoint[] }) {
  return (
    <ChartContainer config={chartConfig} className="h-64 w-full">
      <AreaChart data={points} margin={{ left: 4, right: 8, top: 8 }}>
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="checkedAt"
          tickLine={false}
          axisLine={false}
          minTickGap={32}
          tickFormatter={formatTime}
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          width={48}
          tickFormatter={(value: number) => `${value} ms`}
        />
        <ChartTooltip
          content={
            <ChartTooltipContent
              labelFormatter={(value) => formatTime(String(value))}
              formatter={(value) => [`${value} ms`, "Response time"]}
            />
          }
        />
        <Area
          dataKey="responseTimeMs"
          type="monotone"
          fill="var(--color-responseTimeMs)"
          fillOpacity={0.2}
          stroke="var(--color-responseTimeMs)"
          strokeWidth={2}
          dot={false}
          isAnimationActive={false}
        />
      </AreaChart>
    </ChartContainer>
  );
}
