/**
 * The HTTP checker.
 *
 * Wraps the SSRF-safe fetcher and turns its result into the shape the
 * classifier and the database expect.
 */

import { safeFetch } from "@/lib/security/safe-fetch";
import type { SafeFetchOptions } from "@/lib/security/safe-fetch";
import type { CheckResult, MonitoringSettings } from "./types";

/**
 * Performs one HTTP check.
 *
 * @param url the normalised URL stored on the website row
 * @param settings the monitoring settings for the website
 */
export async function checkHttp(
  url: string,
  settings: Pick<MonitoringSettings, "timeoutMs" | "followRedirects">,
  options: SafeFetchOptions = {},
): Promise<CheckResult> {
  const result = await safeFetch(url, {
    timeoutMs: settings.timeoutMs,
    followRedirects: settings.followRedirects,
    ...options,
  });

  if (!result.ok) {
    return {
      ok: false,
      errorClass: result.errorClass,
      reason: result.reason,
      responseTimeMs: result.responseTimeMs,
    };
  }

  return {
    ok: true,
    statusCode: result.statusCode,
    responseTimeMs: result.responseTimeMs,
    finalUrl: result.finalUrl,
    redirects: result.redirects,
    bodyBytes: result.bodyBytes,
  };
}
