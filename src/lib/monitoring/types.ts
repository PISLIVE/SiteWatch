/**
 * Monitoring engine types.
 *
 * These are the contracts shared by the checker, the classifier, the
 * scheduler and the worker. They are deliberately free of any database or
 * network detail so the pure parts can be unit tested.
 */

/**
 * Why a check failed.
 *
 * Mirrors the `error_class` enum in the database.
 */
export type ErrorClass =
  | "dns_failure"
  | "connection_refused"
  | "timeout"
  | "tls_error"
  | "http_error"
  | "response_too_large"
  | "blocked_address"
  | "unknown";

/**
 * The outcome of a single HTTP check.
 */
export type CheckResult =
  | {
      ok: true;
      statusCode: number;
      responseTimeMs: number;
      /** The URL the response came from, after any redirects. */
      finalUrl: string;
      /** How many redirects were followed. */
      redirects: number;
      /** The bytes read from the body (capped). */
      bodyBytes: number;
    }
  | {
      ok: false;
      errorClass: ErrorClass;
      /** A short, safe explanation. Never contains internal details. */
      reason: string;
      responseTimeMs: number;
    };

/**
 * The outcome of a TLS inspection.
 */
export type SslResult =
  | {
      ok: true;
      valid: boolean;
      subject: string | null;
      issuer: string | null;
      validFrom: Date | null;
      validTo: Date | null;
      serialNumber: string | null;
      protocol: string | null;
    }
  | {
      ok: false;
      errorClass: Extract<ErrorClass, "tls_error" | "dns_failure" | "timeout" | "unknown">;
      reason: string;
    };

/**
 * The status of a website.
 *
 * Mirrors the `website_status` enum in the database.
 */
export type WebsiteStatus =
  | "operational"
  | "degraded"
  | "down"
  | "unknown"
  | "paused";

/**
 * The status of a single check.
 *
 * Mirrors the `check_result` enum in the database.
 */
export type CheckOutcome = "up" | "degraded" | "down";

/**
 * The monitoring settings for one website.
 *
 * This is the subset of `monitoring_configs` the engine needs.
 */
export type MonitoringSettings = {
  intervalSeconds: number;
  timeoutMs: number;
  failureThreshold: number;
  recoveryThreshold: number;
  expectedStatusCodes: number[];
  followRedirects: boolean;
  sslEnabled: boolean;
};

/**
 * A website that is due for a check.
 */
export type DueWebsite = {
  id: string;
  userId: string;
  name: string;
  url: string;
  host: string;
  monitoringEnabled: boolean;
  /** When the website was last checked, or null when it never was. */
  lastCheckedAt: Date | null;
  settings: MonitoringSettings;
};
