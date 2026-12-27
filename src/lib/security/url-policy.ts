/**
 * URL policy.
 *
 * This module decides whether a user-supplied URL may be monitored and
 * normalises it for storage. It is the input half of the SSRF control; the
 * monitoring engine's `safe-fetch` re-applies the same rules to every
 * resolved address and every redirect target (see `SECURITY.md` §4).
 */

import { classifyHost, type BlockedReason } from "./ip-guard";

/** Schemes a monitored site may use. */
export const ALLOWED_SCHEMES = ["http:", "https:"] as const;

/**
 * Ports a monitored site may use. A narrow list keeps the engine away from
 * administrative interfaces that are rarely exposed to the internet.
 */
export const ALLOWED_PORTS = [80, 443, 8080, 8443] as const;

export type UrlPolicyResult =
  | { ok: true; url: string; host: string }
  | { ok: false; reason: string };

/**
 * Validates and normalises a URL.
 *
 * Normalisation lower-cases the scheme and host, drops the default port,
 * removes a trailing slash from the path and strips the fragment. The result
 * is what gets stored, so the same site always produces the same row.
 */
export function applyUrlPolicy(input: string): UrlPolicyResult {
  const trimmed = input.trim();

  if (trimmed.length === 0) {
    return { ok: false, reason: "Enter a URL." };
  }

  if (trimmed.length > 2048) {
    return { ok: false, reason: "The URL is too long." };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      reason: "Enter a full URL, for example https://example.com.",
    };
  }

  if (!(ALLOWED_SCHEMES as readonly string[]).includes(parsed.protocol)) {
    return {
      ok: false,
      reason: "Only http:// and https:// URLs can be monitored.",
    };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      reason: "Remove the username and password from the URL.",
    };
  }

  const host = parsed.hostname.toLowerCase();

  if (host.length === 0) {
    return { ok: false, reason: "The URL needs a hostname." };
  }

  const port = parsed.port === "" ? null : Number.parseInt(parsed.port, 10);
  if (port !== null && !(ALLOWED_PORTS as readonly number[]).includes(port)) {
    return {
      ok: false,
      reason: `Port ${port} is not monitored. Use ${ALLOWED_PORTS.join(", ")}.`,
    };
  }

  const blocked: BlockedReason | null = classifyHost(host);
  if (blocked) {
    return {
      ok: false,
      reason: `${host} cannot be monitored because ${blocked.replace(/-/g, " ")} addresses are not allowed.`,
    };
  }

  const isDefaultPort =
    (parsed.protocol === "http:" && port === 80) ||
    (parsed.protocol === "https:" && port === 443);

  const authority =
    port === null || isDefaultPort ? host : `${host}:${port}`;
  const path = parsed.pathname === "/" ? "" : parsed.pathname.replace(/\/$/, "");

  const normalised = `${parsed.protocol}//${authority}${path}${parsed.search}`;

  return { ok: true, url: normalised, host };
}

/**
 * The hostname stored on the website row.
 *
 * @returns the lower-cased hostname, or null when the URL cannot be parsed.
 */
export function extractHost(input: string): string | null {
  try {
    return new URL(input).hostname.toLowerCase();
  } catch {
    return null;
  }
}
