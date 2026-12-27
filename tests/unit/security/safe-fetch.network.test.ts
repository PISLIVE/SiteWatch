import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  performPinnedRequest,
  type RequestTarget,
} from "@/lib/security/safe-fetch";

/**
 * The real request path of the safe fetcher, exercised against a local
 * server.
 *
 * The guard is not involved here: `performPinnedRequest` is the transport
 * only, and the guard runs before it in `safeFetch`. These tests prove the
 * transport keeps the Host header, honours the timeout and caps the body.
 */

let server: Server;
let origin: string;

beforeAll(async () => {
  server = createServer((request, response) => {
    const url = request.url ?? "/";

    if (url === "/slow") {
      // Never answers, so the timeout fires.
      return;
    }

    if (url === "/large") {
      response.writeHead(200, { "content-type": "text/plain" });
      response.end("x".repeat(200_000));
      return;
    }

    if (url === "/redirect") {
      response.writeHead(302, { location: "/echo" });
      response.end();
      return;
    }

    response.writeHead(200, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        host: request.headers.host,
        userAgent: request.headers["user-agent"],
        method: request.method,
      }),
    );
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const address = server.address() as AddressInfo;
  origin = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
});

/**
 * Builds a request target for the local server.
 */
function target(path: string, overrides: Partial<RequestTarget> = {}) {
  return {
    url: new URL(`${origin}${path}`),
    address: "127.0.0.1",
    family: 4 as const,
    method: "GET",
    headers: {},
    timeoutMs: 5_000,
    maxResponseBytes: 262_144,
    ...overrides,
  };
}

describe("performPinnedRequest", () => {
  it("returns the status code and the body", async () => {
    const response = await performPinnedRequest(target("/echo"));
    expect(response.statusCode).toBe(200);
    expect(response.body.toString()).toContain("127.0.0.1");
  });

  it("keeps the Host header of the original hostname", async () => {
    const requestTarget = target("/echo", {
      headers: { host: "example.com" },
    });
    const response = await performPinnedRequest(requestTarget);

    const body = JSON.parse(response.body.toString()) as { host: string };
    expect(body.host).toBe("example.com");
  });

  it("sets a user agent by default", async () => {
    const response = await performPinnedRequest(target("/echo"));
    const body = JSON.parse(response.body.toString()) as { userAgent: string };
    expect(body.userAgent).toContain("SiteWatch");
  });

  it("aborts when the timeout is exceeded", async () => {
    await expect(
      performPinnedRequest(target("/slow", { timeoutMs: 250 })),
    ).rejects.toMatchObject({ code: "ETIMEDOUT" });
  });

  it("refuses a response larger than the cap", async () => {
    await expect(
      performPinnedRequest(target("/large", { maxResponseBytes: 1_000 })),
    ).rejects.toMatchObject({ code: "ERESPONSETOOLARGE" });
  });

  it("returns the redirect without following it", async () => {
    const response = await performPinnedRequest(target("/redirect"));
    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toBe("/echo");
  });
});
