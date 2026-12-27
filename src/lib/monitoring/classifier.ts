/**
 * Result classification.
 *
 * Turns the raw outcome of a check into the status a user sees. The rules
 * come from `docs/MONITORING_ENGINE.md` §4 and are deliberately small and
 * total, so they can be exhaustively unit tested.
 */

import type {
  CheckOutcome,
  CheckResult,
  ErrorClass,
  MonitoringSettings,
  WebsiteStatus,
} from "./types";

/**
 * The error classes that mean the site could not be reached at all.
 */
const DOWN_ERROR_CLASSES: ReadonlySet<ErrorClass> = new Set([
  "dns_failure",
  "connection_refused",
  "timeout",
  "tls_error",
]);

/**
 * The error classes that mean the request was blocked or malformed rather
 * than the site being down.
 *
 * These do not count towards the failure threshold: a blocked address is a
 * configuration problem, not an outage.
 */
const NON_FAILURE_ERROR_CLASSES: ReadonlySet<ErrorClass> = new Set([
  "blocked_address",
]);

/**
 * Classifies a check result into the outcome of the check itself.
 *
 * @returns `up`, `degraded` or `down`.
 */
export function classifyOutcome(result: CheckResult): CheckOutcome {
  if (!result.ok) {
    if (NON_FAILURE_ERROR_CLASSES.has(result.errorClass)) return "degraded";
    if (DOWN_ERROR_CLASSES.has(result.errorClass)) return "down";
    return "down";
  }

  return result.statusCode >= 200 && result.statusCode < 400 ? "up" : "degraded";
}

/**
 * Classifies a check against the website's expected status codes.
 *
 * A site that answers with a status outside the accepted list is
 * `degraded`: it responded, but not in a way the user considers healthy.
 */
export function classifyStatus(
  result: CheckResult,
  settings: Pick<MonitoringSettings, "expectedStatusCodes">,
): WebsiteStatus {
  if (!result.ok) {
    if (result.errorClass === "blocked_address") return "unknown";
    if (DOWN_ERROR_CLASSES.has(result.errorClass)) return "down";
    return "down";
  }

  return settings.expectedStatusCodes.includes(result.statusCode)
    ? "operational"
    : "degraded";
}

/**
 * True when the outcome should count towards the failure threshold.
 *
 * Blocked addresses and oversized responses do not count: the site was not
 * proven to be down, so an outage must not be declared on their basis.
 */
export function countsAsFailure(
  result: CheckResult,
  outcome: CheckOutcome,
): boolean {
  if (!result.ok && NON_FAILURE_ERROR_CLASSES.has(result.errorClass)) {
    return false;
  }
  return outcome !== "up";
}

/**
 * True when the outcome should count towards the recovery threshold.
 */
export function countsAsSuccess(outcome: CheckOutcome): boolean {
  return outcome === "up";
}
