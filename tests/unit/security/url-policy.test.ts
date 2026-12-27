import { describe, expect, it } from "vitest";

import { ALLOWED_PORTS, applyUrlPolicy } from "@/lib/security/url-policy";

describe("applyUrlPolicy", () => {
  it("accepts a public https URL and normalises it", () => {
    const result = applyUrlPolicy("https://example.com");
    expect(result).toEqual({
      ok: true,
      url: "https://example.com",
      host: "example.com",
    });
  });

  it("strips the default port", () => {
    const result = applyUrlPolicy("https://example.com:443/path");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.url).toBe("https://example.com/path");
  });

  it("keeps a non-default allow-listed port", () => {
    const result = applyUrlPolicy("http://example.com:8080");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.url).toBe("http://example.com:8080");
  });

  it("lower-cases the host but keeps the path", () => {
    const result = applyUrlPolicy("https://Example.COM/Some/Path");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.url).toBe("https://example.com/Some/Path");
      expect(result.host).toBe("example.com");
    }
  });

  it("removes a trailing slash from the path", () => {
    const result = applyUrlPolicy("https://example.com/blog/");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.url).toBe("https://example.com/blog");
  });

  it("keeps the query string", () => {
    const result = applyUrlPolicy("https://example.com/check?ping=1");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.url).toBe("https://example.com/check?ping=1");
  });

  it("rejects an empty URL", () => {
    const result = applyUrlPolicy("   ");
    expect(result.ok).toBe(false);
  });

  it("rejects a URL that cannot be parsed", () => {
    const result = applyUrlPolicy("not a url");
    expect(result.ok).toBe(false);
  });

  it("rejects non-http schemes", () => {
    for (const url of [
      "ftp://example.com",
      "file:///etc/passwd",
      "gopher://example.com",
      "data:text/plain,hello",
      "javascript:alert(1)",
    ]) {
      expect(applyUrlPolicy(url).ok).toBe(false);
    }
  });

  it("rejects embedded credentials", () => {
    const result = applyUrlPolicy("https://user:pass@example.com");
    expect(result.ok).toBe(false);
  });

  it("rejects a port outside the allow-list", () => {
    const result = applyUrlPolicy("https://example.com:22");
    expect(result.ok).toBe(false);
  });

  it("accepts every allow-listed port", () => {
    for (const port of ALLOWED_PORTS) {
      const result = applyUrlPolicy(`https://example.com:${port}`);
      expect(result.ok).toBe(true);
    }
  });

  it("rejects loopback and private addresses", () => {
    for (const url of [
      "http://127.0.0.1",
      "http://localhost:3000",
      "http://10.0.0.1",
      "http://192.168.1.1",
      "http://172.16.0.1",
      "http://169.254.169.254",
      "http://[::1]",
      "http://[fc00::1]",
      "http://[fe80::1]",
    ]) {
      expect(applyUrlPolicy(url).ok).toBe(false);
    }
  });

  it("rejects numeric encodings of a loopback address", () => {
    for (const url of [
      "http://2130706433",
      "http://0177.0.0.1",
      "http://0x7f000001",
      "http://127.1",
    ]) {
      expect(applyUrlPolicy(url).ok).toBe(false);
    }
  });

  it("rejects an over-long URL", () => {
    const result = applyUrlPolicy(`https://example.com/${"a".repeat(2100)}`);
    expect(result.ok).toBe(false);
  });
});
