/**
 * The single outbound HTTP door.
 *
 * Every request the monitoring engine makes to a user-supplied URL goes
 * through this module. The rules, from `SECURITY.md` §4:
 *
 * 1. The URL must pass the URL policy (scheme, credentials, port).
 * 2. The hostname is resolved **once**; every returned address is checked
 *    against the IP deny-list.
 * 3. The connection is pinned to the address that was checked, so a DNS
 *    answer that changes between validation and connect cannot be used to
 *    reach a private address (resolve-then-pin).
 * 4. Redirects are followed manually, and each redirect target goes through
 *    steps 1–3 again.
 * 5. The request has a timeout and the response body is capped.
 */

import { lookup as dnsLookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";

import { classifyIpLiteral } from "./ip-guard";
import { applyUrlPolicy } from "./url-policy";
import type { ErrorClass } from "@/lib/monitoring/types";

/** The default request timeout. */
export const DEFAULT_TIMEOUT_MS = 10_000;

/** The default cap on the response body. */
export const DEFAULT_MAX_RESPONSE_BYTES = 256 * 1024;

/** The default cap on the number of redirects followed. */
export const DEFAULT_MAX_REDIRECTS = 5;

/** The status codes that are followed as redirects. */
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export type SafeFetchOptions = {
  timeoutMs?: number;
  maxResponseBytes?: number;
  maxRedirects?: number;
  followRedirects?: boolean;
  method?: string;
  headers?: Record<string, string>;
  userAgent?: string;
};

export type SafeFetchSuccess = {
  ok: true;
  statusCode: number;
  responseTimeMs: number;
  bodyBytes: number;
  finalUrl: string;
  redirects: number;
};

export type SafeFetchFailure = {
  ok: false;
  errorClass: ErrorClass;
  reason: string;
  responseTimeMs: number;
};

export type SafeFetchResult = SafeFetchSuccess | SafeFetchFailure;

/**
 * A resolved address.
 */
export type ResolvedAddress = {
  address: string;
  family: 4 | 6;
};

/**
 * The low-level response the fetcher works with.
 *
 * Injected in tests so the security logic can be exercised without a
 * network.
 */
export type RawResponse = {
  statusCode: number;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
};

/**
 * The seams the fetcher uses to reach the network.
 */
export type SafeFetchDependencies = {
  resolveHost?: (host: string) => Promise<ResolvedAddress[]>;
  request?: (target: RequestTarget) => Promise<RawResponse>;
};

export type RequestTarget = {
  url: URL;
  /** The address the connection is pinned to. */
  address: string;
  family: 4 | 6;
  method: string;
  headers: Record<string, string>;
  timeoutMs: number;
  maxResponseBytes: number;
};

/**
 * Resolves a hostname to its addresses.
 *
 * An IP literal is returned as-is, so it is checked by the same code path as
 * a resolved address.
 */
async function defaultResolveHost(host: string): Promise<ResolvedAddress[]> {
  const literalReason = classifyIpLiteral(host);
  if (literalReason) {
    const family = host.includes(":") ? 6 : 4;
    return [{ address: host, family }];
  }

  const results = await dnsLookup(host, { all: true, verbatim: true });
  return results.map((entry) => ({
    address: entry.address,
    family: entry.family === 6 ? 6 : 4,
  }));
}

/**
 * Maps a Node error onto an error class.
 */
export function classifyNetworkError(error: unknown): ErrorClass {
  const code =
    typeof error === "object" && error !== null
      ? (error as { code?: string }).code
      : undefined;

  switch (code) {
    case "ENOTFOUND":
    case "EAI_AGAIN":
      return "dns_failure";
    case "ECONNREFUSED":
    case "ECONNRESET":
    case "EPIPE":
      return "connection_refused";
    case "ETIMEDOUT":
    case "ESOCKETTIMEDOUT":
    case "UND_ERR_CONNECT_TIMEOUT":
    case "UND_ERR_HEADERS_TIMEOUT":
      return "timeout";
    case "CERT_HAS_EXPIRED":
    case "CERT_NOT_YET_VALID":
    case "DEPTH_ZERO_SELF_SIGNED_CERT":
    case "SELF_SIGNED_CERT_IN_CHAIN":
    case "UNABLE_TO_VERIFY_LEAF_SIGNATURE":
    case "ERR_TLS_CERT_ALTNAME_INVALID":
    case "ERR_SSL_WRONG_VERSION_NUMBER":
      return "tls_error";
    default:
      return "unknown";
  }
}

/**
 * Checks every resolved address against the deny-list.
 *
 * @returns null when all addresses are public, or the reason the first
 * offending address was refused.
 */
export function findBlockedAddress(
  addresses: ResolvedAddress[],
): { address: string; reason: string } | null {
  for (const entry of addresses) {
    const reason = classifyIpLiteral(entry.address);
    if (reason) {
      return {
        address: entry.address,
        reason: `The address ${entry.address} cannot be monitored because ${reason.replace(/-/g, " ")} addresses are not allowed.`,
      };
    }
  }
  return null;
}

/**
 * Performs the actual request with the connection pinned to the address that
 * was validated.
 */
export async function performPinnedRequest(
  target: RequestTarget,
): Promise<RawResponse> {
  const { url } = target;
  const isHttps = url.protocol === "https:";

  const headers: Record<string, string> = {
    host: url.host,
    accept: "*/*",
    "accept-encoding": "identity",
    "user-agent": target.headers["user-agent"] ?? "SiteWatch/0.1 (+monitoring)",
    ...target.headers,
  };

  const requestFn = isHttps ? https.request : http.request;

  return new Promise<RawResponse>((resolve, reject) => {
    const request = requestFn(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port === "" ? undefined : url.port,
        path: `${url.pathname}${url.search}`,
        method: target.method,
        headers,
        // The SNI name and the Host header stay the original hostname while
        // the socket connects to the pinned address.
        servername: isHttps ? url.hostname : undefined,
        lookup: (
          _hostname: string,
          lookupOptions: { all?: boolean } | unknown,
          callback: (
            error: NodeJS.ErrnoException | null,
            address: string | { address: string; family: number }[],
            family?: number,
          ) => void,
        ) => {
          const wantsAll =
            typeof lookupOptions === "object" &&
            lookupOptions !== null &&
            (lookupOptions as { all?: boolean }).all === true;

          // Node asks for every address when it selects a family itself; the
          // pinned address is always the only one offered.
          if (wantsAll) {
            callback(null, [{ address: target.address, family: target.family }]);
            return;
          }

          callback(null, target.address, target.family);
        },
        rejectUnauthorized: true,
      },
      (response) => {
        const chunks: Buffer[] = [];
        let size = 0;
        let settled = false;

        const fail = (error: Error) => {
          if (settled) return;
          settled = true;
          response.destroy();
          reject(error);
        };

        response.on("data", (chunk: Buffer) => {
          if (settled) return;
          size += chunk.length;
          if (size > target.maxResponseBytes) {
            // The cap is enforced while the body streams in, so an oversized
            // response is never fully read.
            fail(
              Object.assign(new Error("response too large"), {
                code: "ERESPONSETOOLARGE",
              }),
            );
            return;
          }
          chunks.push(chunk);
        });

        response.on("end", () => {
          if (settled) return;
          settled = true;
          resolve({
            statusCode: response.statusCode ?? 0,
            headers: response.headers,
            body: Buffer.concat(chunks),
          });
        });

        response.on("error", fail);
      },
    );

    request.setTimeout(target.timeoutMs, () => {
      request.destroy(
        Object.assign(new Error("request timed out"), {
          code: "ETIMEDOUT",
        }),
      );
    });

    request.on("error", reject);
    request.end();
  });
}

/**
 * Fetches a URL with every SSRF control applied.
 *
 * The URL is validated, the hostname is resolved and every address checked,
 * the connection is pinned to a validated address, and every redirect target
 * goes through the same checks.
 */
export async function safeFetch(
  rawUrl: string,
  options: SafeFetchOptions = {},
  dependencies: SafeFetchDependencies = {},
): Promise<SafeFetchResult> {
  const resolveHost = dependencies.resolveHost ?? defaultResolveHost;
  const performRequest = dependencies.request ?? performPinnedRequest;

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxResponseBytes = options.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const followRedirects = options.followRedirects ?? true;
  const method = options.method ?? "GET";

  const startedAt = Date.now();

  let currentUrl = rawUrl;
  let redirects = 0;

  for (;;) {
    const policy = applyUrlPolicy(currentUrl);
    if (!policy.ok) {
      return {
        ok: false,
        errorClass: "blocked_address",
        reason: policy.reason,
        responseTimeMs: Date.now() - startedAt,
      };
    }

    let parsed: URL;
    try {
      parsed = new URL(policy.url);
    } catch {
      return {
        ok: false,
        errorClass: "blocked_address",
        reason: "The URL could not be parsed.",
        responseTimeMs: Date.now() - startedAt,
      };
    }

    let addresses: ResolvedAddress[];
    try {
      addresses = await resolveHost(parsed.hostname);
    } catch {
      return {
        ok: false,
        errorClass: "dns_failure",
        reason: `The hostname ${parsed.hostname} could not be resolved.`,
        responseTimeMs: Date.now() - startedAt,
      };
    }

    if (addresses.length === 0) {
      return {
        ok: false,
        errorClass: "dns_failure",
        reason: `The hostname ${parsed.hostname} did not resolve to an address.`,
        responseTimeMs: Date.now() - startedAt,
      };
    }

    const blocked = findBlockedAddress(addresses);
    if (blocked) {
      return {
        ok: false,
        errorClass: "blocked_address",
        reason: blocked.reason,
        responseTimeMs: Date.now() - startedAt,
      };
    }

    const requestStartedAt = Date.now();

    let response: RawResponse;
    try {
      response = await performRequest({
        url: parsed,
        address: addresses[0].address,
        family: addresses[0].family,
        method,
        headers: {
          ...options.headers,
          "user-agent": options.userAgent ?? "SiteWatch/0.1 (+monitoring)",
        },
        timeoutMs,
        maxResponseBytes,
      });
    } catch (error) {
      const errorClass = classifyNetworkError(error);
      if (errorClass === "unknown" && isTooLarge(error)) {
        return {
          ok: false,
          errorClass: "response_too_large",
          reason: "The response was larger than the monitoring limit.",
          responseTimeMs: Date.now() - startedAt,
        };
      }
      return {
        ok: false,
        errorClass,
        reason: describeError(errorClass),
        responseTimeMs: Date.now() - startedAt,
      };
    }

    const location = response.headers.location;
    const isRedirect =
      REDIRECT_STATUSES.has(response.statusCode) &&
      typeof location === "string" &&
      location.length > 0;

    if (isRedirect && followRedirects) {
      if (redirects >= maxRedirects) {
        return {
          ok: false,
          errorClass: "unknown",
          reason: "The site redirected too many times.",
          responseTimeMs: Date.now() - startedAt,
        };
      }

      let next: string;
      try {
        next = new URL(location, parsed).toString();
      } catch {
        return {
          ok: false,
          errorClass: "unknown",
          reason: "The site redirected to an address that could not be read.",
          responseTimeMs: Date.now() - startedAt,
        };
      }

      redirects += 1;
      currentUrl = next;
      continue;
    }

    return {
      ok: true,
      statusCode: response.statusCode,
      responseTimeMs: Date.now() - requestStartedAt,
      bodyBytes: response.body.length,
      finalUrl: parsed.toString(),
      redirects,
    };
  }
}

/**
 * True when the error means the response body exceeded the cap.
 */
function isTooLarge(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: string }).code === "ERESPONSETOOLARGE"
  );
}

/**
 * A short, user-safe explanation of an error class.
 */
export function describeError(errorClass: ErrorClass): string {
  switch (errorClass) {
    case "dns_failure":
      return "The hostname could not be resolved.";
    case "connection_refused":
      return "The connection was refused.";
    case "timeout":
      return "The request timed out.";
    case "tls_error":
      return "The TLS handshake failed.";
    case "http_error":
      return "The server returned an unexpected status.";
    case "response_too_large":
      return "The response was larger than the monitoring limit.";
    case "blocked_address":
      return "The address is not allowed.";
    default:
      return "The check failed for an unknown reason.";
  }
}
