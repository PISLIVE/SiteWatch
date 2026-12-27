import { describe, expect, it } from "vitest";

import {
  classifyHost,
  classifyIpLiteral,
  classifyIpv4,
  classifyIpv6,
  isHostAllowed,
  parseIpv6,
  parseNumericIpv4,
} from "@/lib/security/ip-guard";

describe("parseNumericIpv4", () => {
  it("parses dotted quads", () => {
    expect(parseNumericIpv4("127.0.0.1")).toBe(0x7f000001);
    expect(parseNumericIpv4("8.8.8.8")).toBe(0x08080808);
    expect(parseNumericIpv4("0.0.0.0")).toBe(0);
  });

  it("parses the decimal form", () => {
    expect(parseNumericIpv4("2130706433")).toBe(0x7f000001);
  });

  it("parses the octal form", () => {
    expect(parseNumericIpv4("0177.0.0.1")).toBe(0x7f000001);
    expect(parseNumericIpv4("017700000001")).toBe(0x7f000001);
  });

  it("parses the hexadecimal form", () => {
    expect(parseNumericIpv4("0x7f000001")).toBe(0x7f000001);
    expect(parseNumericIpv4("0x7f.0.0.1")).toBe(0x7f000001);
  });

  it("parses the short forms", () => {
    expect(parseNumericIpv4("127.1")).toBe(0x7f000001);
    expect(parseNumericIpv4("127.0.1")).toBe(0x7f000001);
  });

  it("rejects malformed input", () => {
    expect(parseNumericIpv4("")).toBeNull();
    expect(parseNumericIpv4("1.2.3.4.5")).toBeNull();
    expect(parseNumericIpv4("256.0.0.1")).toBeNull();
    expect(parseNumericIpv4("1.2.3.example")).toBeNull();
    expect(parseNumericIpv4("0x7f0000011")).toBeNull();
  });
});

describe("parseIpv6", () => {
  it("parses a full address", () => {
    expect(parseIpv6("2001:0db8:0000:0000:0000:0000:0000:0001")).toEqual([
      0x20, 0x01, 0x0d, 0xb8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x01,
    ]);
  });

  it("parses compressed addresses", () => {
    expect(parseIpv6("::1")).toEqual([
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1,
    ]);
    expect(parseIpv6("fc00::1")).toEqual([
      0xfc, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1,
    ]);
  });

  it("parses an embedded IPv4 tail", () => {
    const bytes = parseIpv6("::ffff:127.0.0.1");
    expect(bytes?.slice(12)).toEqual([127, 0, 0, 1]);
  });

  it("strips a zone index", () => {
    expect(parseIpv6("fe80::1%eth0")).toEqual(
      parseIpv6("fe80::1"),
    );
  });

  it("rejects malformed input", () => {
    expect(parseIpv6("")).toBeNull();
    expect(parseIpv6("gggg::1")).toBeNull();
    expect(parseIpv6("1:2:3:4:5:6:7")).toBeNull();
    expect(parseIpv6("1::2::3")).toBeNull();
  });
});

describe("classifyIpv4", () => {
  it("blocks loopback", () => {
    expect(classifyIpv4(0x7f000001)).toBe("loopback");
    expect(classifyIpv4(0x7fffffff)).toBe("loopback");
  });

  it("blocks the private ranges", () => {
    expect(classifyIpv4(0x0a000001)).toBe("private");
    expect(classifyIpv4(0xac100001)).toBe("private");
    expect(classifyIpv4(0xac1f0001)).toBe("private");
    expect(classifyIpv4(0xc0a80001)).toBe("private");
  });

  it("blocks link-local, including the cloud metadata endpoint", () => {
    expect(classifyIpv4(0xa9fea9fe)).toBe("link-local");
    expect(classifyIpv4(0xa9fe0001)).toBe("link-local");
  });

  it("blocks carrier-grade NAT", () => {
    expect(classifyIpv4(0x64400001)).toBe("carrier-grade-nat");
  });

  it("blocks multicast and reserved", () => {
    expect(classifyIpv4(0xe0000001)).toBe("multicast");
    expect(classifyIpv4(0xf0000001)).toBe("reserved");
    expect(classifyIpv4(0x00000000)).toBe("unspecified");
  });

  it("allows public addresses", () => {
    expect(classifyIpv4(0x08080808)).toBeNull();
    expect(classifyIpv4(0x1db8d822)).toBeNull();
  });
});

describe("classifyIpv6", () => {
  it("blocks loopback and unspecified", () => {
    expect(classifyIpv6(parseIpv6("::1")!)).toBe("loopback");
    expect(classifyIpv6(parseIpv6("::")!)).toBe("unspecified");
  });

  it("blocks unique-local and link-local", () => {
    expect(classifyIpv6(parseIpv6("fc00::1")!)).toBe("unique-local");
    expect(classifyIpv6(parseIpv6("fd00::1")!)).toBe("unique-local");
    expect(classifyIpv6(parseIpv6("fe80::1")!)).toBe("link-local");
  });

  it("blocks multicast", () => {
    expect(classifyIpv6(parseIpv6("ff02::1")!)).toBe("multicast");
  });

  it("unmaps and re-checks IPv4-mapped addresses", () => {
    expect(classifyIpv6(parseIpv6("::ffff:127.0.0.1")!)).toBe("loopback");
    expect(classifyIpv6(parseIpv6("::ffff:10.0.0.1")!)).toBe("private");
  });

  it("allows public addresses", () => {
    expect(classifyIpv6(parseIpv6("2001:db8::1")!)).toBeNull();
  });
});

describe("classifyIpLiteral", () => {
  it("classifies IPv4 literals", () => {
    expect(classifyIpLiteral("127.0.0.1")).toBe("loopback");
    expect(classifyIpLiteral("10.0.0.1")).toBe("private");
    expect(classifyIpLiteral("192.168.1.1")).toBe("private");
    expect(classifyIpLiteral("172.16.0.1")).toBe("private");
    expect(classifyIpLiteral("169.254.169.254")).toBe("link-local");
    expect(classifyIpLiteral("8.8.8.8")).toBeNull();
  });

  it("classifies numeric encodings of the loopback address", () => {
    expect(classifyIpLiteral("2130706433")).toBe("loopback");
    expect(classifyIpLiteral("0177.0.0.1")).toBe("loopback");
    expect(classifyIpLiteral("0x7f000001")).toBe("loopback");
    expect(classifyIpLiteral("127.1")).toBe("loopback");
  });

  it("classifies IPv6 literals", () => {
    expect(classifyIpLiteral("::1")).toBe("loopback");
    expect(classifyIpLiteral("[::1]")).toBe("loopback");
    expect(classifyIpLiteral("[fc00::1]")).toBe("unique-local");
    expect(classifyIpLiteral("[fe80::1]")).toBe("link-local");
    expect(classifyIpLiteral("[2001:db8::1]")).toBeNull();
  });

  it("ignores hostnames", () => {
    expect(classifyIpLiteral("example.com")).toBeNull();
  });
});

describe("classifyHost", () => {
  it("blocks localhost by name", () => {
    expect(classifyHost("localhost")).toBe("loopback");
    expect(classifyHost("LOCALHOST")).toBe("loopback");
  });

  it("blocks the cloud metadata hostname", () => {
    expect(classifyHost("metadata.google.internal")).toBe("metadata");
    expect(classifyHost("169.254.169.254")).toBe("metadata");
  });

  it("allows public hostnames", () => {
    expect(classifyHost("example.com")).toBeNull();
    expect(classifyHost("8.8.8.8")).toBeNull();
    expect(isHostAllowed("example.com")).toBe(true);
    expect(isHostAllowed("127.0.0.1")).toBe(false);
  });
});
