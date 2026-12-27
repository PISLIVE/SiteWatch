import type { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

import { apiData, apiError } from "@/lib/api/responses";

/**
 * The API envelope, as documented in `docs/API.md` §1.
 */

describe("apiData", () => {
  it("wraps the payload in a data key", async () => {
    const response = apiData({ id: "abc" }, 201);
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ data: { id: "abc" } });
  });

  it("defaults to 200", async () => {
    const response = apiData({ ok: true });
    expect(response.status).toBe(200);
  });
});

describe("apiError", () => {
  it("wraps the message in an error key", async () => {
    const response = apiError("not_found", "That website was not found.", 404);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: { code: "not_found", message: "That website was not found." },
    });
  });

  it("includes details when they are given", async () => {
    const response = apiError(
      "validation_error",
      "The request was not valid.",
      400,
      [{ path: "name", message: "Give the website a name." }],
    );

    expect(await response.json()).toEqual({
      error: {
        code: "validation_error",
        message: "The request was not valid.",
        details: [{ path: "name", message: "Give the website a name." }],
      },
    });
  });

  it("never leaks internals in the message", async () => {
    const response = apiError(
      "internal_error",
      "Something went wrong. Try again.",
      500,
    );
    const body = await response.text();
    expect(body).not.toContain("stack");
    expect(body).not.toContain("select");
  });
});

describe("unauthenticated access", () => {
  it("returns 401 when there is no session", async () => {
    vi.resetModules();
    vi.doMock("@/lib/db/session", () => ({
      getCurrentUser: async () => null,
      requireUser: async () => {
        throw new Error("not used");
      },
    }));

    const { POST } = await import("@/app/api/websites/route");
    const request = new Request("http://localhost/api/websites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Blog", url: "https://example.com" }),
    });
    const response = await POST(request as unknown as NextRequest);

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: { code: "unauthenticated", message: "Sign in to continue." },
    });

    vi.doUnmock("@/lib/db/session");
    vi.resetModules();
  });
});
