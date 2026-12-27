import { describe, expect, it } from "vitest";

import {
  classifyOutcome,
  classifyStatus,
  countsAsFailure,
  countsAsSuccess,
} from "@/lib/monitoring/classifier";
import type { CheckResult } from "@/lib/monitoring/types";

/**
 * The classification rules from `docs/MONITORING_ENGINE.md` §4 and
 * `docs/TESTING.md` §3.4.
 */

const ACCEPTED = [200, 201, 204, 301, 302, 304, 401, 403, 404, 405, 410];

/**
 * A successful check with the given status code.
 */
function up(statusCode: number): CheckResult {
  return {
    ok: true,
    statusCode,
    responseTimeMs: 100,
    finalUrl: "https://example.com",
    redirects: 0,
    bodyBytes: 10,
  };
}

/**
 * A failed check with the given error class.
 */
function failed(errorClass: CheckResult extends never ? never : string): CheckResult {
  return {
    ok: false,
    errorClass: errorClass as never,
    reason: "failed",
    responseTimeMs: 100,
  };
}

describe("classifyOutcome", () => {
  it("marks an accepted status as up", () => {
    expect(classifyOutcome(up(200))).toBe("up");
    expect(classifyOutcome(up(204))).toBe("up");
  });

  it("marks a server error as degraded", () => {
    expect(classifyOutcome(up(503))).toBe("degraded");
    expect(classifyOutcome(up(429))).toBe("degraded");
  });

  it("marks an unreachable host as down", () => {
    expect(classifyOutcome(failed("dns_failure"))).toBe("down");
    expect(classifyOutcome(failed("connection_refused"))).toBe("down");
    expect(classifyOutcome(failed("timeout"))).toBe("down");
    expect(classifyOutcome(failed("tls_error"))).toBe("down");
  });

  it("does not blame the site for a blocked address", () => {
    expect(classifyOutcome(failed("blocked_address"))).toBe("degraded");
  });
});

describe("classifyStatus", () => {
  it("marks an accepted status as operational", () => {
    expect(
      classifyStatus(up(200), { expectedStatusCodes: ACCEPTED }),
    ).toBe("operational");
  });

  it("marks an unexpected status as degraded", () => {
    expect(
      classifyStatus(up(503), { expectedStatusCodes: ACCEPTED }),
    ).toBe("degraded");
  });

  it("marks an unreachable host as down", () => {
    expect(
      classifyStatus(failed("timeout"), { expectedStatusCodes: ACCEPTED }),
    ).toBe("down");
  });

  it("marks a blocked address as unknown", () => {
    expect(
      classifyStatus(failed("blocked_address"), {
        expectedStatusCodes: ACCEPTED,
      }),
    ).toBe("unknown");
  });
});

describe("countsAsFailure", () => {
  it("counts an unreachable host as a failure", () => {
    expect(countsAsFailure(failed("timeout"), "down")).toBe(true);
  });

  it("counts an unexpected status as a failure", () => {
    expect(countsAsFailure(up(503), "degraded")).toBe(true);
  });

  it("does not count a healthy response as a failure", () => {
    expect(countsAsFailure(up(200), "up")).toBe(false);
  });

  it("does not count a blocked address as a failure", () => {
    expect(countsAsFailure(failed("blocked_address"), "degraded")).toBe(false);
  });
});

describe("countsAsSuccess", () => {
  it("counts only an up outcome as a success", () => {
    expect(countsAsSuccess("up")).toBe(true);
    expect(countsAsSuccess("degraded")).toBe(false);
    expect(countsAsSuccess("down")).toBe(false);
  });
});
