/**
 * Pure helpers that turn raw check rows into the figures the UI shows.
 *
 * Nothing here talks to the database or the network, so the arithmetic is
 * easy to unit test and cannot drift between the detail page and the
 * dashboard.
 */

import type { CheckOutcome } from "./types";

/**
 * The subset of a check the summaries need.
 */
export type HistorySample = {
  checkedAt: Date | string;
  result: CheckOutcome;
  responseTimeMs: number | null;
};

/**
 * The availability figures for a set of checks.
 */
export type UptimeSummary = {
  total: number;
  up: number;
  degraded: number;
  down: number;
  /**
   * The percentage of checks that were fully `up`, rounded to one decimal.
   * Null when there are no samples. A `degraded` check still answered, so it
   * is counted under `degraded`, not as uptime.
   */
  uptimePercent: number | null;
  /** Mean response time over the checks that recorded one. */
  averageResponseTimeMs: number | null;
};

/** One point in the response-time series (oldest first). */
export type ResponsePoint = {
  /** ISO timestamp, used as the chart label. */
  checkedAt: string;
  responseTimeMs: number;
};

/**
 * Normalises a timestamp that may arrive as a Date or a string.
 */
export function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

/**
 * Summarises availability and latency over the samples.
 */
export function summariseUptime(samples: HistorySample[]): UptimeSummary {
  let up = 0;
  let degraded = 0;
  let down = 0;
  let responseTotal = 0;
  let responseCount = 0;

  for (const sample of samples) {
    if (sample.result === "up") up += 1;
    else if (sample.result === "degraded") degraded += 1;
    else down += 1;

    if (typeof sample.responseTimeMs === "number") {
      responseTotal += sample.responseTimeMs;
      responseCount += 1;
    }
  }

  const total = samples.length;

  return {
    total,
    up,
    degraded,
    down,
    uptimePercent:
      total === 0 ? null : Math.round((up / total) * 1000) / 10,
    averageResponseTimeMs:
      responseCount === 0
        ? null
        : Math.round(responseTotal / responseCount),
  };
}

/**
 * Builds a response-time series, oldest first, capped to the most recent
 * `limit` points.
 *
 * Samples without a recorded response time are skipped: they carry no value
 * to plot, and a gap in a latency chart is more honest than a zero.
 */
export function buildResponseSeries(
  samples: HistorySample[],
  limit = 50,
): ResponsePoint[] {
  const points: ResponsePoint[] = [];

  for (const sample of samples) {
    if (typeof sample.responseTimeMs !== "number") continue;
    points.push({
      checkedAt: toDate(sample.checkedAt).toISOString(),
      responseTimeMs: sample.responseTimeMs,
    });
  }

  points.sort(
    (a, b) => new Date(a.checkedAt).getTime() - new Date(b.checkedAt).getTime(),
  );

  return points.slice(-limit);
}

/**
 * The health of a certificate relative to now.
 */
export type SslStatus = "ok" | "expiring" | "expired" | "invalid" | "none";

/**
 * The SSL figures shown for one website.
 */
export type SslSummary = {
  status: SslStatus;
  valid: boolean | null;
  issuer: string | null;
  validTo: Date | null;
  /** Whole days until expiry; negative once expired. Null when unknown. */
  daysRemaining: number | null;
};

export type LatestSslFields = {
  sslValid: boolean | null;
  sslValidTo: Date | string | null;
  sslIssuer: string | null;
};

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Turns the SSL fields of the latest check into a display summary.
 *
 * @param latest the latest check's SSL fields, or null when there is none.
 * @param now the reference time (injected for testability).
 * @param warningDays certificates expiring within this many days are
 * `expiring`.
 */
export function summariseSsl(
  latest: LatestSslFields | null | undefined,
  now: Date = new Date(),
  warningDays = 14,
): SslSummary {
  if (!latest || (latest.sslValid === null && latest.sslValidTo === null)) {
    return {
      status: "none",
      valid: null,
      issuer: null,
      validTo: null,
      daysRemaining: null,
    };
  }

  const validTo = latest.sslValidTo ? toDate(latest.sslValidTo) : null;
  const daysRemaining =
    validTo === null
      ? null
      : Math.ceil((validTo.getTime() - now.getTime()) / MS_PER_DAY);

  const base = {
    valid: latest.sslValid,
    issuer: latest.sslIssuer,
    validTo,
    daysRemaining,
  } as const;

  if (latest.sslValid === false) {
    return { status: "invalid", ...base };
  }

  if (validTo === null) {
    return { status: "ok", ...base };
  }

  if (validTo.getTime() < now.getTime()) {
    return { status: "expired", ...base };
  }

  if (daysRemaining !== null && daysRemaining <= warningDays) {
    return { status: "expiring", ...base };
  }

  return { status: "ok", ...base };
}

/**
 * True when a certificate is expired or inside the warning window.
 *
 * Used by the worker to decide whether an SSL warning should be raised on
 * this cycle.
 */
export function sslWarningDue(
  validTo: Date | string | null | undefined,
  now: Date = new Date(),
  warningDays = 14,
): boolean {
  if (!validTo) return false;
  const target = toDate(validTo);
  if (Number.isNaN(target.getTime())) return false;
  const daysRemaining = Math.ceil(
    (target.getTime() - now.getTime()) / MS_PER_DAY,
  );
  return daysRemaining <= warningDays;
}
