/**
 * The SSL checker.
 *
 * Opens a TLS connection to the monitored host and reads the certificate.
 * The connection uses the same host rules as the HTTP checker: the hostname
 * is resolved once, every address is checked against the deny-list, and the
 * socket is pinned to the address that was checked.
 */

import { lookup as dnsLookup } from "node:dns/promises";
import tls from "node:tls";

import { classifyIpLiteral } from "@/lib/security/ip-guard";
import type { ErrorClass, SslResult } from "./types";

/** The default TLS port. */
export const DEFAULT_SSL_PORT = 443;

/** The default TLS handshake timeout. */
export const DEFAULT_SSL_TIMEOUT_MS = 10_000;

/**
 * The seams the SSL checker uses to reach the network.
 */
export type SslCheckerDependencies = {
  resolveHost?: (
    host: string,
  ) => Promise<{ address: string; family: 4 | 6 }[]>;
  connect?: (options: SslConnectOptions) => Promise<PeerCertificateInfo>;
};

/**
 * The options the TLS connection is made with.
 */
export type SslConnectOptions = {
  host: string;
  port: number;
  servername: string;
  address: string;
  family: 4 | 6;
  timeoutMs: number;
};

/**
 * The certificate fields the checker records.
 */
export type PeerCertificateInfo = {
  subject?: string | null;
  issuer?: string | null;
  validFrom?: Date | null;
  validTo?: Date | null;
  serialNumber?: string | null;
  protocol?: string | null;
  verified: boolean;
};

/**
 * Resolves a hostname to its addresses.
 */
async function defaultResolveHost(
  host: string,
): Promise<{ address: string; family: 4 | 6 }[]> {
  const literalReason = classifyIpLiteral(host);
  if (literalReason) {
    return [{ address: host, family: host.includes(":") ? 6 : 4 }];
  }

  const results = await dnsLookup(host, { all: true, verbatim: true });
  return results.map((entry) => ({
    address: entry.address,
    family: entry.family === 6 ? 6 : 4,
  }));
}

/**
 * Opens the TLS connection and reads the peer certificate.
 */
async function defaultConnect(
  options: SslConnectOptions,
): Promise<PeerCertificateInfo> {
  return new Promise<PeerCertificateInfo>((resolve, reject) => {
    const socket = tls.connect({
      host: options.host,
      port: options.port,
      servername: options.servername,
      rejectUnauthorized: false,
      lookup: (
        _hostname: string,
        lookupOptions: { all?: boolean } | unknown,
        callback: (
          error: NodeJS.ErrnoException | null,
          address: string | { address: string; family: number }[],
          family?: number,
        ) => void,
      ) => {
        // Node asks for every address when it selects a family itself; the
        // pinned address is always the only one offered.
        const wantsAll =
          typeof lookupOptions === "object" &&
          lookupOptions !== null &&
          (lookupOptions as { all?: boolean }).all === true;

        if (wantsAll) {
          callback(null, [{ address: options.address, family: options.family }]);
          return;
        }

        callback(null, options.address, options.family);
      },
    });

    const fail = (error: Error & { code?: string }) => {
      socket.destroy();
      reject(error);
    };

    socket.setTimeout(options.timeoutMs, () => {
      fail(
        Object.assign(new Error("tls timeout"), { code: "ETIMEDOUT" }),
      );
    });

    socket.on("error", fail);

    socket.on("secureConnect", () => {
      const certificate = socket.getPeerCertificate();
      const authorized = socket.authorized;
      const error = socket.authorizationError;

      const info: PeerCertificateInfo = {
        subject: certificate.subject?.CN ?? null,
        issuer: certificate.issuer?.CN ?? null,
        validFrom: certificate.valid_from ? new Date(certificate.valid_from) : null,
        validTo: certificate.valid_to ? new Date(certificate.valid_to) : null,
        serialNumber: certificate.serialNumber ?? null,
        protocol: socket.getProtocol() ?? null,
        verified: Boolean(authorized),
      };

      socket.end();

      if (!authorized && error) {
        // The certificate did not validate. The details are returned rather
        // than thrown so the caller can mark the site as degraded.
        resolve(info);
        return;
      }

      resolve(info);
    });
  });
}

/**
 * Inspects the TLS certificate of a host.
 *
 * @param host the hostname to inspect
 */
export async function inspectSsl(
  host: string,
  options: { timeoutMs?: number; port?: number } = {},
  dependencies: SslCheckerDependencies = {},
): Promise<SslResult> {
  const resolveHost = dependencies.resolveHost ?? defaultResolveHost;
  const connect = dependencies.connect ?? defaultConnect;
  const timeoutMs = options.timeoutMs ?? DEFAULT_SSL_TIMEOUT_MS;
  const port = options.port ?? DEFAULT_SSL_PORT;

  let addresses: { address: string; family: 4 | 6 }[];
  try {
    addresses = await resolveHost(host);
  } catch {
    return {
      ok: false,
      errorClass: "dns_failure",
      reason: `The hostname ${host} could not be resolved.`,
    };
  }

  if (addresses.length === 0) {
    return {
      ok: false,
      errorClass: "dns_failure",
      reason: `The hostname ${host} did not resolve to an address.`,
    };
  }

  for (const entry of addresses) {
    if (classifyIpLiteral(entry.address)) {
      return {
        ok: false,
        errorClass: "tls_error",
        reason: `The address ${entry.address} is not allowed, so the certificate was not inspected.`,
      };
    }
  }

  try {
    const info = await connect({
      host,
      port,
      servername: host,
      address: addresses[0].address,
      family: addresses[0].family,
      timeoutMs,
    });

    return {
      ok: true,
      valid: info.verified,
      subject: info.subject ?? null,
      issuer: info.issuer ?? null,
      validFrom: info.validFrom ?? null,
      validTo: info.validTo ?? null,
      serialNumber: info.serialNumber ?? null,
      protocol: info.protocol ?? null,
    };
  } catch (error) {
    return {
      ok: false,
      errorClass: classifyTlsError(error),
      reason: "The TLS handshake failed.",
    };
  }
}

/**
 * Maps a Node error onto a TLS error class.
 */
export function classifyTlsError(
  error: unknown,
): Extract<ErrorClass, "dns_failure" | "timeout" | "tls_error" | "unknown"> {
  const code =
    typeof error === "object" && error !== null
      ? (error as { code?: string }).code
      : undefined;

  switch (code) {
    case "ENOTFOUND":
    case "EAI_AGAIN":
      return "dns_failure";
    case "ETIMEDOUT":
    case "ESOCKETTIMEDOUT":
      return "timeout";
    default:
      return "tls_error";
  }
}
