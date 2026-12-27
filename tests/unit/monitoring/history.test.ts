import { describe, expect, it } from "vitest";

import {
  buildResponseSeries,
  sslWarningDue,
  summariseSsl,
  summariseUptime,
  toDate,
  type HistorySample,
} from "@/lib/monitoring/history";

function sample(
  result: HistorySample["result"],
  responseTimeMs: number | null,
  checkedAt = "2026-01-01T00:00:00.000Z",
): HistorySample {
  return { result, responseTimeMs, checkedAt };
}

describe("summariseUptime", () => {
  it("returns nulls for an empty set", () => {
    const summary = summariseUptime([]);
    expect(summary).toEqual({
      total: 0,
      up: 0,
      degraded: 0,
      down: 0,
      uptimePercent: null,
      averageResponseTimeMs: null,
    });
  });

  it("counts each outcome and rounds uptime to one decimal", () => {
    const summary = summariseUptime([
      sample("up", 100),
      sample("up", 200),
      sample("degraded", 300),
      sample("down", null),
    ]);
    expect(summary.total).toBe(4);
    expect(summary.up).toBe(2);
    expect(summary.degraded).toBe(1);
    expect(summary.down).toBe(1);
    expect(summary.uptimePercent).toBe(50);
    expect(summary.averageResponseTimeMs).toBe(200);
  });

  it("rounds a third to one decimal place", () => {
    const summary = summariseUptime([
      sample("up", 10),
      sample("down", 10),
      sample("down", 10),
    ]);
    expect(summary.uptimePercent).toBe(33.3);
  });

  it("ignores null response times in the average", () => {
    const summary = summariseUptime([
      sample("down", null),
      sample("up", 120),
      sample("up", 80),
    ]);
    expect(summary.averageResponseTimeMs).toBe(100);
  });

  it("returns a null average when no sample recorded a time", () => {
    const summary = summariseUptime([sample("down", null)]);
    expect(summary.averageResponseTimeMs).toBeNull();
  });
});

describe("buildResponseSeries", () => {
  it("skips samples without a response time", () => {
    const series = buildResponseSeries([
      sample("up", 100, "2026-01-01T00:00:00.000Z"),
      sample("down", null, "2026-01-02T00:00:00.000Z"),
      sample("up", 120, "2026-01-03T00:00:00.000Z"),
    ]);
    expect(series).toHaveLength(2);
    expect(series.map((p) => p.responseTimeMs)).toEqual([100, 120]);
  });

  it("orders points oldest first regardless of input order", () => {
    const series = buildResponseSeries([
      sample("up", 300, "2026-01-03T00:00:00.000Z"),
      sample("up", 100, "2026-01-01T00:00:00.000Z"),
      sample("up", 200, "2026-01-02T00:00:00.000Z"),
    ]);
    expect(series.map((p) => p.responseTimeMs)).toEqual([100, 200, 300]);
  });

  it("keeps only the most recent points up to the limit", () => {
    const series = buildResponseSeries(
      [
        sample("up", 100, "2026-01-01T00:00:00.000Z"),
        sample("up", 200, "2026-01-02T00:00:00.000Z"),
        sample("up", 300, "2026-01-03T00:00:00.000Z"),
      ],
      2,
    );
    expect(series.map((p) => p.responseTimeMs)).toEqual([200, 300]);
  });
});

describe("toDate", () => {
  it("passes a Date through and parses a string", () => {
    const date = new Date("2026-05-01T12:00:00.000Z");
    expect(toDate(date)).toBe(date);
    expect(toDate("2026-05-01T12:00:00.000Z").toISOString()).toBe(
      date.toISOString(),
    );
  });
});

describe("summariseSsl", () => {
  const now = new Date("2026-06-01T00:00:00.000Z");

  it("returns none when there is no data", () => {
    expect(summariseSsl(null, now).status).toBe("none");
    expect(
      summariseSsl({ sslValid: null, sslValidTo: null, sslIssuer: null }, now)
        .status,
    ).toBe("none");
  });

  it("marks an invalid certificate as invalid even with a future date", () => {
    const summary = summariseSsl(
      {
        sslValid: false,
        sslValidTo: "2026-12-01T00:00:00.000Z",
        sslIssuer: "X",
      },
      now,
    );
    expect(summary.status).toBe("invalid");
    expect(summary.valid).toBe(false);
  });

  it("reports an expired certificate", () => {
    const summary = summariseSsl(
      {
        sslValid: true,
        sslValidTo: "2026-05-30T00:00:00.000Z",
        sslIssuer: "X",
      },
      now,
    );
    expect(summary.status).toBe("expired");
    expect(summary.daysRemaining).toBeLessThan(0);
  });

  it("reports expiring inside the warning window", () => {
    const summary = summariseSsl(
      {
        sslValid: true,
        sslValidTo: "2026-06-10T00:00:00.000Z",
        sslIssuer: "X",
      },
      now,
      14,
    );
    expect(summary.status).toBe("expiring");
    expect(summary.daysRemaining).toBe(9);
  });

  it("reports ok beyond the warning window", () => {
    const summary = summariseSsl(
      {
        sslValid: true,
        sslValidTo: "2026-09-01T00:00:00.000Z",
        sslIssuer: "X",
      },
      now,
      14,
    );
    expect(summary.status).toBe("ok");
    expect(summary.issuer).toBe("X");
  });

  it("treats valid-with-no-date as ok", () => {
    const summary = summariseSsl(
      { sslValid: true, sslValidTo: null, sslIssuer: "X" },
      now,
    );
    expect(summary.status).toBe("ok");
    expect(summary.daysRemaining).toBeNull();
  });
});

describe("sslWarningDue", () => {
  const now = new Date("2026-06-01T00:00:00.000Z");

  it("is false without a date", () => {
    expect(sslWarningDue(null, now)).toBe(false);
    expect(sslWarningDue(undefined, now)).toBe(false);
  });

  it("is true when expired or inside the window", () => {
    expect(sslWarningDue("2026-05-01T00:00:00.000Z", now, 14)).toBe(true);
    expect(sslWarningDue("2026-06-10T00:00:00.000Z", now, 14)).toBe(true);
  });

  it("is false when comfortably in the future", () => {
    expect(sslWarningDue("2026-09-01T00:00:00.000Z", now, 14)).toBe(false);
  });
});
