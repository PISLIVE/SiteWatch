/**
 * Incident lifecycle decisions.
 *
 * The counters and thresholds live on the website and its config; this
 * module turns them into the single action the persistence layer should take.
 * It is pure so the state machine can be tested exhaustively without a
 * database.
 *
 * The rules come from `docs/MONITORING_ENGINE.md` §5:
 * - open only when the site is confirmed `down` after the failure threshold;
 * - never open a second incident while one is open (the DB enforces this too);
 * - resolve only after the recovery threshold.
 */

import type { WebsiteStatus } from "./types";

/**
 * The action the persistence layer should take for this check.
 *
 * - `open` — create a new incident;
 * - `increment` — add to the already-open incident's failed-check count;
 * - `resolve` — close the open incident;
 * - `none` — leave incidents untouched.
 */
export type IncidentAction = "open" | "increment" | "resolve" | "none";

export type IncidentDecisionInput = {
  /** The status the website will show after this check. */
  nextStatus: WebsiteStatus;
  /** Whether this check counted towards the failure threshold. */
  countsAsFailure: boolean;
  /** Whether this check counted towards the recovery threshold. */
  countsAsSuccess: boolean;
  consecutiveFailures: number;
  consecutiveSuccesses: number;
  failureThreshold: number;
  recoveryThreshold: number;
  /** Whether the website already has an open incident. */
  hasOpenIncident: boolean;
};

/**
 * Decides what to do with incidents for one check.
 */
export function decideIncidentAction(
  input: IncidentDecisionInput,
): IncidentAction {
  const confirmedDown =
    input.countsAsFailure &&
    input.nextStatus === "down" &&
    input.consecutiveFailures >= input.failureThreshold;

  if (confirmedDown) {
    return input.hasOpenIncident ? "increment" : "open";
  }

  const confirmedRecovered =
    input.countsAsSuccess &&
    input.hasOpenIncident &&
    input.consecutiveSuccesses >= input.recoveryThreshold;

  if (confirmedRecovered) {
    return "resolve";
  }

  return "none";
}
