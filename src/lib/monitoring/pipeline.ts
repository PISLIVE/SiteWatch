/**
 * The check pipeline.
 *
 * One website, one check: HTTP, then SSL, then classification, then
 * persistence. The incident and notification steps are not part of this
 * phase — they arrive in Phase 7 and Phase 8 — but the counters this
 * pipeline maintains are what they will read.
 */

import {
  classifyOutcome,
  classifyStatus,
  countsAsFailure,
  countsAsSuccess,
} from "./classifier";
import { checkHttp } from "./http-checker";
import { inspectSsl } from "./ssl-checker";
import type { DueWebsite } from "./types";

/**
 * The check that is written to the database.
 *
 * Declared here rather than imported from the data access layer, so the
 * pipeline can be tested without a database connection.
 */
export type PersistCheckInput = {
  websiteId: string;
  outcome: "up" | "degraded" | "down";
  httpStatus: number | null;
  responseTimeMs: number | null;
  errorClass: string | null;
  sslValid: boolean | null;
  sslValidTo: Date | null;
  sslIssuer: string | null;
  status: "operational" | "degraded" | "down" | "unknown" | "paused";
  countsAsFailure: boolean;
  countsAsSuccess: boolean;
  failureThreshold: number;
  recoveryThreshold: number;
};

export type PersistCheck = (input: PersistCheckInput) => Promise<{
  checkId: string;
  websiteId: string;
  /** Optional so tests can persist without incident handling. */
  incidentAction?: "open" | "increment" | "resolve" | "none";
}>;

/**
 * The dependencies of the pipeline, injected so it can be tested without a
 * database or a network.
 */
export type CheckPipelineDependencies = {
  checkHttp?: typeof checkHttp;
  inspectSsl?: typeof inspectSsl;
  persist?: PersistCheck;
};

/**
 * The result of running one check.
 */
export type CheckPipelineResult = {
  websiteId: string;
  outcome: "up" | "degraded" | "down";
  status: "operational" | "degraded" | "down" | "unknown" | "paused";
  httpStatus: number | null;
  responseTimeMs: number | null;
  errorClass: string | null;
  consecutiveFailures: number;
  consecutiveSuccesses: number;
  /** What happened to incidents for this check. */
  incidentAction: "open" | "increment" | "resolve" | "none";
};

/**
 * Runs one check for one website and persists the result.
 */
export async function runCheck(
  website: DueWebsite,
  dependencies: CheckPipelineDependencies = {},
): Promise<CheckPipelineResult> {
  const runHttp = dependencies.checkHttp ?? checkHttp;
  const runSsl = dependencies.inspectSsl ?? inspectSsl;
  // The data access layer is imported lazily so a unit test never opens a
  // database connection.
  const save =
    dependencies.persist ??
    (await import("@/lib/db/queries/monitoring")).persistCheck;

  if (!website.monitoringEnabled) {
    return {
      websiteId: website.id,
      outcome: "up",
      status: "paused",
      httpStatus: null,
      responseTimeMs: null,
      errorClass: null,
      consecutiveFailures: 0,
      consecutiveSuccesses: 0,
      incidentAction: "none",
    };
  }

  const http = await runHttp(website.url, website.settings);

  const ssl =
    website.settings.sslEnabled && http.ok
      ? await runSsl(website.host, {
          timeoutMs: website.settings.timeoutMs,
        })
      : null;

  const outcome = classifyOutcome(http);
  const status = classifyStatus(http, website.settings);
  const failure = countsAsFailure(http, outcome);
  const success = countsAsSuccess(outcome);

  // A certificate that does not validate makes the site degraded even when
  // the HTTP check passed.
  const finalStatus =
    ssl && ssl.ok && !ssl.valid && status === "operational"
      ? "degraded"
      : status;

  const persisted = await save({
    websiteId: website.id,
    outcome,
    httpStatus: http.ok ? http.statusCode : null,
    responseTimeMs: http.responseTimeMs,
    errorClass: http.ok ? null : http.errorClass,
    sslValid: ssl ? (ssl.ok ? ssl.valid : null) : null,
    sslValidTo: ssl && ssl.ok ? ssl.validTo : null,
    sslIssuer: ssl && ssl.ok ? ssl.issuer : null,
    status: finalStatus,
    countsAsFailure: failure,
    countsAsSuccess: success,
    failureThreshold: website.settings.failureThreshold,
    recoveryThreshold: website.settings.recoveryThreshold,
  });

  return {
    websiteId: website.id,
    outcome,
    status: finalStatus,
    httpStatus: http.ok ? http.statusCode : null,
    responseTimeMs: http.responseTimeMs,
    errorClass: http.ok ? null : http.errorClass,
    consecutiveFailures: failure ? 1 : 0,
    consecutiveSuccesses: success ? 1 : 0,
    incidentAction: persisted.incidentAction ?? "none",
  };
}
