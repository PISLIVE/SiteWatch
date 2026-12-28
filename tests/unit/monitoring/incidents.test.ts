import { describe, expect, it } from "vitest";

import {
  decideIncidentAction,
  type IncidentDecisionInput,
} from "@/lib/monitoring/incidents";

function input(
  overrides: Partial<IncidentDecisionInput> = {},
): IncidentDecisionInput {
  return {
    nextStatus: "operational",
    countsAsFailure: false,
    countsAsSuccess: true,
    consecutiveFailures: 0,
    consecutiveSuccesses: 1,
    failureThreshold: 3,
    recoveryThreshold: 2,
    hasOpenIncident: false,
    ...overrides,
  };
}

describe("decideIncidentAction", () => {
  it("does nothing while the site is healthy", () => {
    expect(decideIncidentAction(input())).toBe("none");
  });

  it("does not open before the failure threshold", () => {
    expect(
      decideIncidentAction(
        input({
          nextStatus: "degraded",
          countsAsFailure: true,
          countsAsSuccess: false,
          consecutiveFailures: 2,
        }),
      ),
    ).toBe("none");
  });

  it("opens at the failure threshold when no incident is open", () => {
    expect(
      decideIncidentAction(
        input({
          nextStatus: "down",
          countsAsFailure: true,
          countsAsSuccess: false,
          consecutiveFailures: 3,
        }),
      ),
    ).toBe("open");
  });

  it("increments instead of opening a duplicate", () => {
    expect(
      decideIncidentAction(
        input({
          nextStatus: "down",
          countsAsFailure: true,
          countsAsSuccess: false,
          consecutiveFailures: 4,
          hasOpenIncident: true,
        }),
      ),
    ).toBe("increment");
  });

  it("does not open an incident for a degraded (5xx) site", () => {
    expect(
      decideIncidentAction(
        input({
          nextStatus: "degraded",
          countsAsFailure: true,
          countsAsSuccess: false,
          consecutiveFailures: 5,
          hasOpenIncident: false,
        }),
      ),
    ).toBe("none");
  });

  it("keeps the incident open during partial recovery", () => {
    expect(
      decideIncidentAction(
        input({
          nextStatus: "down",
          countsAsFailure: false,
          countsAsSuccess: true,
          consecutiveSuccesses: 1,
          hasOpenIncident: true,
        }),
      ),
    ).toBe("none");
  });

  it("resolves at the recovery threshold", () => {
    expect(
      decideIncidentAction(
        input({
          nextStatus: "operational",
          consecutiveSuccesses: 2,
          hasOpenIncident: true,
        }),
      ),
    ).toBe("resolve");
  });

  it("does not resolve when there is no open incident", () => {
    expect(
      decideIncidentAction(
        input({
          nextStatus: "operational",
          consecutiveSuccesses: 5,
          hasOpenIncident: false,
        }),
      ),
    ).toBe("none");
  });
});
