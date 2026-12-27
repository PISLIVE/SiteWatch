import { describe, expect, it } from "vitest";

import {
  checkWebsiteUrl,
  createWebsiteSchema,
  toggleWebsiteSchema,
  updateWebsiteSchema,
  websiteIdSchema,
} from "@/lib/validation/website";

describe("websiteIdSchema", () => {
  it("accepts a uuid", () => {
    expect(
      websiteIdSchema.safeParse("1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed").success,
    ).toBe(true);
  });

  it("rejects anything that is not a uuid", () => {
    expect(websiteIdSchema.safeParse("not-a-uuid").success).toBe(false);
    expect(websiteIdSchema.safeParse("").success).toBe(false);
  });
});

describe("createWebsiteSchema", () => {
  it("accepts a name and a public URL", () => {
    const parsed = createWebsiteSchema.safeParse({
      name: "My blog",
      url: "https://example.com",
    });
    expect(parsed.success).toBe(true);
  });

  it("requires a name", () => {
    const parsed = createWebsiteSchema.safeParse({
      name: "   ",
      url: "https://example.com",
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects a name longer than 100 characters", () => {
    const parsed = createWebsiteSchema.safeParse({
      name: "a".repeat(101),
      url: "https://example.com",
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects a URL longer than 2048 characters", () => {
    const parsed = createWebsiteSchema.safeParse({
      name: "My blog",
      url: `https://example.com/${"a".repeat(2048)}`,
    });
    expect(parsed.success).toBe(false);
  });

  it("coerces the interval to a number", () => {
    const parsed = createWebsiteSchema.safeParse({
      name: "My blog",
      url: "https://example.com",
      intervalSeconds: "300",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.intervalSeconds).toBe(300);
  });

  it("rejects an interval below 30 seconds", () => {
    const parsed = createWebsiteSchema.safeParse({
      name: "My blog",
      url: "https://example.com",
      intervalSeconds: 10,
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects an interval above 24 hours", () => {
    const parsed = createWebsiteSchema.safeParse({
      name: "My blog",
      url: "https://example.com",
      intervalSeconds: 90000,
    });
    expect(parsed.success).toBe(false);
  });
});

describe("updateWebsiteSchema", () => {
  it("accepts a single field", () => {
    expect(updateWebsiteSchema.safeParse({ name: "New name" }).success).toBe(
      true,
    );
  });

  it("rejects an empty patch", () => {
    const parsed = updateWebsiteSchema.safeParse({});
    expect(parsed.success).toBe(false);
  });

  it("rejects a timeout outside 1s to 60s", () => {
    expect(
      updateWebsiteSchema.safeParse({ timeoutMs: 500 }).success,
    ).toBe(false);
    expect(
      updateWebsiteSchema.safeParse({ timeoutMs: 90000 }).success,
    ).toBe(false);
  });

  it("rejects thresholds outside 1 to 10", () => {
    expect(
      updateWebsiteSchema.safeParse({ failureThreshold: 0 }).success,
    ).toBe(false);
    expect(
      updateWebsiteSchema.safeParse({ recoveryThreshold: 11 }).success,
    ).toBe(false);
  });
});

describe("toggleWebsiteSchema", () => {
  it("accepts a boolean", () => {
    expect(
      toggleWebsiteSchema.safeParse({ monitoringEnabled: true }).success,
    ).toBe(true);
  });

  it("rejects a non-boolean", () => {
    expect(
      toggleWebsiteSchema.safeParse({ monitoringEnabled: "yes" }).success,
    ).toBe(false);
  });

  it("rejects a missing field", () => {
    expect(toggleWebsiteSchema.safeParse({}).success).toBe(false);
  });
});

describe("checkWebsiteUrl", () => {
  it("normalises a public URL", () => {
    const result = checkWebsiteUrl("https://Example.com/");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.url).toBe("https://example.com");
      expect(result.host).toBe("example.com");
    }
  });

  it("refuses a loopback address", () => {
    const result = checkWebsiteUrl("http://127.0.0.1");
    expect(result.ok).toBe(false);
  });

  it("refuses a non-http scheme", () => {
    const result = checkWebsiteUrl("file:///etc/passwd");
    expect(result.ok).toBe(false);
  });
});
