import { describe, expect, it } from "vitest";

import {
  classifyNetworkError,
  findBlockedAddress,
  safeFetch,
  type RawResponse,
  type ResolvedAddress,
} from "@/lib/security/safe-fetch";

/**
 * The SSRF test matrix from `docs/TESTING.md` §3.1 and `SECURITY.md` §10.
 *
 * The network is injected, so every case is exercised without touching the
 * outside world. The cases that need a real socket are in
 * `safe-fetch.network.test.ts`.
 */

/**
 * A resolver that always answers with the given addresses.
 */
function resolver(...addresses: ResolvedAddress[]) {
  return async (): Promise<ResolvedAddress[]> => addresses;
}

/**
 * A request that always answers with the given response.
 */
function responder(response: Partial<RawResponse> = {}) {
  return async (): Promise<RawResponse> => ({
    statusCode: 200,
    headers: {},
    body: Buffer.from("ok"),
    ...response,
  });
}

/**
 * The public address used throughout the tests.
 */
const PUBLIC: ResolvedAddress = { address: "93.184.216.34", family: 4 };

describe("findBlockedAddress", () => {
  it("allows a public address", () => {
    expect(findBlockedAddress([PUBLIC])).toBeNull();
  });

  it("refuses the loopback addresses", () => {
    for (const address of [
      "127.0.0.1",
      "127.1.2.3",
      "0.0.0.0",
      "::1",
      "::",
    ]) {
      expect(findBlockedAddress([{ address, family: 4 }])).not.toBeNull();
    }
  });

  it("refuses the private ranges", () => {
    for (const address of [
      "10.0.0.1",
      "10.255.255.255",
      "172.16.0.1",
      "172.31.255.255",
      "192.168.1.1",
      "fc00::1",
      "fd12:3456::1",
    ]) {
      expect(findBlockedAddress([{ address, family: 4 }])).not.toBeNull();
    }
  });

  it("refuses the cloud metadata endpoint", () => {
    expect(
      findBlockedAddress([{ address: "169.254.169.254", family: 4 }]),
    ).not.toBeNull();
  });

  it("refuses the numeric encodings of the loopback address", () => {
    for (const address of ["2130706433", "0x7f000001", "0177.0.0.1"]) {
      expect(findBlockedAddress([{ address, family: 4 }])).not.toBeNull();
    }
  });

  it("refuses link-local and IPv4-mapped addresses", () => {
    for (const address of ["169.254.1.1", "::ffff:127.0.0.1"]) {
      expect(findBlockedAddress([{ address, family: 4 }])).not.toBeNull();
    }
  });

  it("refuses when any one address is blocked", () => {
    const result = findBlockedAddress([
      PUBLIC,
      { address: "10.0.0.1", family: 4 },
    ]);
    expect(result).not.toBeNull();
    expect(result?.address).toBe("10.0.0.1");
  });
});

describe("safeFetch — URL rules", () => {
  it("refuses a non-http scheme", async () => {
    for (const url of [
      "ftp://example.com",
      "file:///etc/passwd",
      "gopher://example.com",
      "data:text/html,x",
    ]) {
      const result = await safeFetch(url, {}, {
        resolveHost: resolver(PUBLIC),
        request: responder(),
      });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.errorClass).toBe("blocked_address");
    }
  });

  it("refuses a URL with embedded credentials", async () => {
    const result = await safeFetch("https://user:pass@example.com", {}, {
      resolveHost: resolver(PUBLIC),
      request: responder(),
    });
    expect(result.ok).toBe(false);
  });

  it("refuses a port outside the allow-list", async () => {
    const result = await safeFetch("https://example.com:22", {}, {
      resolveHost: resolver(PUBLIC),
      request: responder(),
    });
    expect(result.ok).toBe(false);
  });

  it("refuses a URL longer than 2048 characters", async () => {
    const result = await safeFetch(`https://example.com/${"a".repeat(2048)}`, {}, {
      resolveHost: resolver(PUBLIC),
      request: responder(),
    });
    expect(result.ok).toBe(false);
  });
});

describe("safeFetch — address rules", () => {
  it("refuses a hostname that resolves to a private address", async () => {
    const result = await safeFetch("https://internal.example.com", {}, {
      resolveHost: resolver({ address: "192.168.1.10", family: 4 }),
      request: responder(),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errorClass).toBe("blocked_address");
  });

  it("refuses when the host resolves to both public and private addresses", async () => {
    const result = await safeFetch("https://mixed.example.com", {}, {
      resolveHost: resolver(
        PUBLIC,
        { address: "169.254.169.254", family: 4 },
      ),
      request: responder(),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errorClass).toBe("blocked_address");
  });

  it("refuses the cloud metadata address", async () => {
    const result = await safeFetch("https://metadata.example.com", {}, {
      resolveHost: resolver({ address: "169.254.169.254", family: 4 }),
      request: responder(),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errorClass).toBe("blocked_address");
  });

  it("reports a DNS failure when the host does not resolve", async () => {
    const result = await safeFetch("https://nowhere.example.com", {}, {
      resolveHost: async () => {
        throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
      },
      request: responder(),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errorClass).toBe("dns_failure");
  });

  it("reports a DNS failure when the host resolves to nothing", async () => {
    const result = await safeFetch("https://empty.example.com", {}, {
      resolveHost: async () => [],
      request: responder(),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errorClass).toBe("dns_failure");
  });
});

describe("safeFetch — redirects", () => {
  it("follows a redirect to a public address", async () => {
    let call = 0;
    const result = await safeFetch("https://example.com", {}, {
      resolveHost: resolver(PUBLIC),
      request: async () => {
        call += 1;
        return call === 1
          ? {
              statusCode: 301,
              headers: { location: "https://www.example.com/" },
              body: Buffer.from(""),
            }
          : { statusCode: 200, headers: {}, body: Buffer.from("ok") };
      },
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.redirects).toBe(1);
      expect(result.finalUrl).toContain("www.example.com");
    }
  });

  it("refuses a redirect to a private address", async () => {
    const result = await safeFetch("https://example.com", {}, {
      resolveHost: resolver(PUBLIC),
      request: responder({
        statusCode: 302,
        headers: { location: "http://127.0.0.1/admin" },
      }),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errorClass).toBe("blocked_address");
  });

  it("refuses a redirect to a non-http scheme", async () => {
    const result = await safeFetch("https://example.com", {}, {
      resolveHost: resolver(PUBLIC),
      request: responder({
        statusCode: 302,
        headers: { location: "file:///etc/passwd" },
      }),
    });

    expect(result.ok).toBe(false);
  });

  it("refuses a redirect chain longer than the limit", async () => {
    let call = 0;
    const result = await safeFetch("https://example.com", { maxRedirects: 3 }, {
      resolveHost: resolver(PUBLIC),
      request: async () => {
        call += 1;
        return {
          statusCode: 302,
          headers: { location: `https://example.com/${call}` },
          body: Buffer.from(""),
        };
      },
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/redirect/i);
  });

  it("does not follow redirects when they are switched off", async () => {
    const result = await safeFetch(
      "https://example.com",
      { followRedirects: false },
      {
        resolveHost: resolver(PUBLIC),
        request: responder({
          statusCode: 302,
          headers: { location: "http://127.0.0.1/admin" },
        }),
      },
    );

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.statusCode).toBe(302);
  });
});

describe("safeFetch — failures", () => {
  it("classifies a refused connection", async () => {
    const result = await safeFetch("https://example.com", {}, {
      resolveHost: resolver(PUBLIC),
      request: async () => {
        throw Object.assign(new Error("connect ECONNREFUSED"), {
          code: "ECONNREFUSED",
        });
      },
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errorClass).toBe("connection_refused");
  });

  it("classifies a timeout", async () => {
    const result = await safeFetch("https://example.com", {}, {
      resolveHost: resolver(PUBLIC),
      request: async () => {
        throw Object.assign(new Error("timeout"), { code: "ETIMEDOUT" });
      },
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errorClass).toBe("timeout");
  });

  it("classifies a TLS failure", async () => {
    const result = await safeFetch("https://example.com", {}, {
      resolveHost: resolver(PUBLIC),
      request: async () => {
        throw Object.assign(new Error("bad cert"), {
          code: "CERT_HAS_EXPIRED",
        });
      },
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errorClass).toBe("tls_error");
  });

  it("reports an oversized response", async () => {
    const result = await safeFetch("https://example.com", {}, {
      resolveHost: resolver(PUBLIC),
      request: async () => {
        throw Object.assign(new Error("too large"), {
          code: "ERESPONSETOOLARGE",
        });
      },
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errorClass).toBe("response_too_large");
  });

  it("reports an unknown failure without leaking internals", async () => {
    const result = await safeFetch("https://example.com", {}, {
      resolveHost: resolver(PUBLIC),
      request: async () => {
        throw new Error("secret internal detail");
      },
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errorClass).toBe("unknown");
      expect(result.reason).not.toContain("secret internal detail");
    }
  });
});

describe("classifyNetworkError", () => {
  it("maps the driver error codes onto error classes", () => {
    expect(classifyNetworkError({ code: "ENOTFOUND" })).toBe("dns_failure");
    expect(classifyNetworkError({ code: "ECONNREFUSED" })).toBe(
      "connection_refused",
    );
    expect(classifyNetworkError({ code: "ETIMEDOUT" })).toBe("timeout");
    expect(classifyNetworkError({ code: "CERT_HAS_EXPIRED" })).toBe(
      "tls_error",
    );
    expect(classifyNetworkError({ code: "SOMETHING_ELSE" })).toBe("unknown");
    expect(classifyNetworkError(new Error("plain"))).toBe("unknown");
  });
});
