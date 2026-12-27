import { describe, expect, it, vi } from "vitest";

import { runCheck, type PersistCheckInput } from "@/lib/monitoring/pipeline";
import type { DueWebsite } from "@/lib/monitoring/types";

/**
 * The check pipeline: HTTP, then SSL, then classification, then
 * persistence.
 */

function website(overrides: Partial<DueWebsite> = {}): DueWebsite {
  return {
    id: "website-1",
    userId: "user-1",
    name: "My site",
    url: "https://example.com",
    host: "example.com",
    monitoringEnabled: true,
    lastCheckedAt: null,
    settings: {
      intervalSeconds: 300,
      timeoutMs: 10_000,
      failureThreshold: 3,
      recoveryThreshold: 2,
      expectedStatusCodes: [200, 204],
      followRedirects: true,
      sslEnabled: true,
    },
    ...overrides,
  };
}

/**
 * A persist function that records what it was given.
 */
function recorder() {
  const saved: PersistCheckInput[] = [];
  const persist = vi.fn(async (input: PersistCheckInput) => {
    saved.push(input);
    return { checkId: "check-1", websiteId: input.websiteId };
  });
  return { saved, persist };
}

/**
 * A healthy HTTP response.
 */
const healthy = {
  ok: true as const,
  statusCode: 200,
  responseTimeMs: 120,
  finalUrl: "https://example.com",
  redirects: 0,
  bodyBytes: 100,
};

describe("runCheck", () => {
  it("persists a healthy check", async () => {
    const { saved, persist } = recorder();

    const result = await runCheck(website(), {
      checkHttp: async () => healthy,
      inspectSsl: async () => ({
        ok: true,
        valid: true,
        subject: "example.com",
        issuer: "Example CA",
        validFrom: new Date("2026-01-01"),
        validTo: new Date("2027-01-01"),
        serialNumber: "abc",
        protocol: "TLSv1.3",
      }),
      persist,
    });

    expect(result.outcome).toBe("up");
    expect(result.status).toBe("operational");
    expect(result.httpStatus).toBe(200);

    expect(persist).toHaveBeenCalledOnce();
    expect(saved[0].websiteId).toBe("website-1");
    expect(saved[0].outcome).toBe("up");
    expect(saved[0].status).toBe("operational");
    expect(saved[0].countsAsSuccess).toBe(true);
    expect(saved[0].sslValid).toBe(true);
  });

  it("marks a site degraded when the certificate does not validate", async () => {
    const { saved, persist } = recorder();

    const result = await runCheck(website(), {
      checkHttp: async () => healthy,
      inspectSsl: async () => ({
        ok: true,
        valid: false,
        subject: "example.com",
        issuer: null,
        validFrom: null,
        validTo: null,
        serialNumber: null,
        protocol: null,
      }),
      persist,
    });

    expect(result.status).toBe("degraded");
    expect(saved[0].sslValid).toBe(false);
  });

  it("records the error class when the site is unreachable", async () => {
    const { saved, persist } = recorder();

    const result = await runCheck(website(), {
      checkHttp: async () => ({
        ok: false,
        errorClass: "timeout",
        reason: "The request timed out.",
        responseTimeMs: 10_000,
      }),
      inspectSsl: async () => ({
        ok: false,
        errorClass: "timeout",
        reason: "The TLS handshake failed.",
      }),
      persist,
    });

    expect(result.outcome).toBe("down");
    expect(result.errorClass).toBe("timeout");
    expect(result.httpStatus).toBeNull();

    expect(saved[0].countsAsFailure).toBe(true);
    expect(saved[0].countsAsSuccess).toBe(false);
    expect(saved[0].errorClass).toBe("timeout");
  });

  it("does not inspect the certificate when SSL checks are off", async () => {
    const inspectSsl = vi.fn();
    const { persist } = recorder();

    const target = website();
    target.settings.sslEnabled = false;

    await runCheck(target, {
      checkHttp: async () => healthy,
      inspectSsl,
      persist,
    });

    expect(inspectSsl).not.toHaveBeenCalled();
  });

  it("does not check a website whose monitoring is paused", async () => {
    const checkHttp = vi.fn();
    const { persist } = recorder();

    const target = website();
    target.monitoringEnabled = false;

    const result = await runCheck(target, { checkHttp, persist });

    expect(checkHttp).not.toHaveBeenCalled();
    expect(persist).not.toHaveBeenCalled();
    expect(result.status).toBe("paused");
  });
});
