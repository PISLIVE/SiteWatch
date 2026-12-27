/**
 * IP address guard.
 *
 * This module answers one question: "is this address safe to connect to?".
 * It is used by the URL policy when a user submits a website, and later by
 * the monitoring engine's `safe-fetch`, which resolves a hostname and then
 * checks every returned address with the same function.
 *
 * The deny-list follows `SECURITY.md` §4.2. It deliberately errs on the side
 * of refusing: an address that cannot be classified as public is refused.
 */

/**
 * Why an address was refused. The value is safe to surface to a user because
 * it describes the address, not the internals of the check.
 */
export type BlockedReason =
  | "loopback"
  | "private"
  | "link-local"
  | "carrier-grade-nat"
  | "multicast"
  | "reserved"
  | "unspecified"
  | "unique-local"
  | "ipv4-mapped"
  | "metadata";

export const BLOCKED_REASON_MESSAGES: Record<BlockedReason, string> = {
  loopback: "loopback addresses are not monitored",
  private: "private network addresses are not monitored",
  "link-local": "link-local addresses are not monitored",
  "carrier-grade-nat": "carrier-grade NAT addresses are not monitored",
  multicast: "multicast addresses are not monitored",
  reserved: "reserved addresses are not monitored",
  unspecified: "the unspecified address is not monitored",
  "unique-local": "IPv6 unique-local addresses are not monitored",
  "ipv4-mapped": "IPv4-mapped IPv6 addresses are not monitored",
  metadata: "cloud metadata addresses are not monitored",
};

/**
 * Hostnames that always point at a blocked address, so they are refused
 * before any DNS lookup happens.
 */
const BLOCKED_HOSTNAMES = new Map<string, BlockedReason>([
  ["localhost", "loopback"],
  ["localhost.localdomain", "loopback"],
  ["ip6-localhost", "loopback"],
  ["ip6-loopback", "loopback"],
  ["metadata", "metadata"],
  ["metadata.google.internal", "metadata"],
  ["metadata.goog", "metadata"],
  ["instance-data", "metadata"],
]);

/**
 * Parses the legacy "inet_aton" numeric IPv4 forms.
 *
 * Browsers and DNS libraries accept several encodings of the same address,
 * so `127.0.0.1` also arrives as `2130706433`, `0177.0.0.1`, `0x7f000001`
 * and `127.1`. Each part may be decimal, octal (leading `0`) or hexadecimal
 * (leading `0x`), and the final part may span the remaining bytes.
 *
 * @returns the address as a 32-bit unsigned integer, or null when the input
 * is not a numeric IPv4 address.
 */
export function parseNumericIpv4(input: string): number | null {
  const parts = input.split(".");
  if (parts.length === 0 || parts.length > 4) return null;

  const values: number[] = [];

  for (const part of parts) {
    if (part.length === 0) return null;

    let value: number;
    if (/^0x[0-9a-f]+$/i.test(part)) {
      value = Number.parseInt(part.slice(2), 16);
    } else if (/^0[0-7]+$/.test(part)) {
      value = Number.parseInt(part.slice(1), 8);
    } else if (/^[0-9]+$/.test(part)) {
      value = Number.parseInt(part, 10);
    } else {
      return null;
    }

    if (!Number.isSafeInteger(value) || value < 0) return null;
    values.push(value);
  }

  // The last part absorbs the remaining bytes: "a.b" is a 8.24 bit address,
  // "a.b.c" is 8.8.16 and "a" is a full 32 bit address.
  const lastIndex = values.length - 1;
  const byteWidth = 8 * (4 - lastIndex);

  for (let index = 0; index < lastIndex; index += 1) {
    if (values[index] > 0xff) return null;
  }

  if (values[lastIndex] >= 2 ** byteWidth) return null;

  let address = 0;
  for (let index = 0; index < lastIndex; index += 1) {
    address += values[index] * 2 ** (8 * (3 - index));
  }
  address += values[lastIndex];

  return address >>> 0;
}

/**
 * Parses an IPv6 address into its 16 bytes.
 *
 * Supports `::` compression, an embedded IPv4 tail and a zone index
 * (`fe80::1%eth0`). Returns null when the input is not a valid IPv6 address.
 */
export function parseIpv6(input: string): number[] | null {
  let address = input;

  const zoneIndex = address.indexOf("%");
  if (zoneIndex !== -1) address = address.slice(0, zoneIndex);

  if (!address.includes(":")) return null;

  const doubleColonParts = address.split("::");
  if (doubleColonParts.length > 2) return null;

  const toGroups = (part: string): number[] | null => {
    if (part === "") return [];

    const chunks = part.split(":");
    const groups: number[] = [];

    for (let index = 0; index < chunks.length; index += 1) {
      const chunk = chunks[index];

      if (chunk.includes(".")) {
        // An embedded IPv4 address is only valid as the final chunk.
        if (index !== chunks.length - 1) return null;
        const embedded = parseNumericIpv4(chunk);
        if (embedded === null) return null;
        groups.push((embedded >>> 16) & 0xffff, embedded & 0xffff);
        continue;
      }

      if (!/^[0-9a-f]{1,4}$/i.test(chunk)) return null;
      groups.push(Number.parseInt(chunk, 16));
    }

    return groups;
  };

  const head = toGroups(doubleColonParts[0]);
  const tail = doubleColonParts.length === 2 ? toGroups(doubleColonParts[1]) : [];
  if (head === null || tail === null) return null;

  let groups: number[];
  if (doubleColonParts.length === 1) {
    if (head.length !== 8) return null;
    groups = head;
  } else {
    const missing = 8 - head.length - tail.length;
    if (missing < 1) return null;
    groups = [...head, ...Array<number>(missing).fill(0), ...tail];
  }

  const bytes: number[] = [];
  for (const group of groups) {
    bytes.push((group >>> 8) & 0xff, group & 0xff);
  }
  return bytes;
}

/**
 * Classifies a 32-bit IPv4 address against the deny-list.
 *
 * @returns the reason the address is refused, or null when it is public.
 */
export function classifyIpv4(address: number): BlockedReason | null {
  const octet1 = (address >>> 24) & 0xff;
  const octet2 = (address >>> 16) & 0xff;

  if (address === 0) return "unspecified";
  if (octet1 === 0) return "reserved";
  if (octet1 === 127) return "loopback";
  if (octet1 === 10) return "private";
  if (octet1 === 172 && octet2 >= 16 && octet2 <= 31) return "private";
  if (octet1 === 192 && octet2 === 168) return "private";
  if (octet1 === 169 && octet2 === 254) return "link-local";
  if (octet1 === 100 && octet2 >= 64 && octet2 <= 127) {
    return "carrier-grade-nat";
  }
  if (octet1 >= 224 && octet1 <= 239) return "multicast";
  if (octet1 >= 240) return "reserved";

  return null;
}

/**
 * Classifies 16 IPv6 bytes against the deny-list.
 *
 * IPv4-mapped addresses (`::ffff:a.b.c.d`) are unmapped and re-checked as
 * IPv4, so `::ffff:127.0.0.1` cannot slip past the loopback rule.
 */
export function classifyIpv6(bytes: number[]): BlockedReason | null {
  if (bytes.length !== 16) return "reserved";

  const isAllZero = bytes.every((byte) => byte === 0);
  if (isAllZero) return "unspecified";

  const isLoopback =
    bytes.slice(0, 15).every((byte) => byte === 0) && bytes[15] === 1;
  if (isLoopback) return "loopback";

  const firstByte = bytes[0];
  if ((firstByte & 0xfe) === 0xfc) return "unique-local";
  if (firstByte === 0xfe && (bytes[1] & 0xc0) === 0x80) return "link-local";
  if (firstByte === 0xff) return "multicast";

  const isZeroPrefix = bytes.slice(0, 10).every((byte) => byte === 0);

  // ::ffff:a.b.c.d (IPv4-mapped) and ::a.b.c.d (IPv4-compatible). Both are
  // unmapped and re-checked, so ::ffff:127.0.0.1 cannot slip past the
  // loopback rule.
  if (isZeroPrefix && bytes[10] === 0xff && bytes[11] === 0xff) {
    const embedded = readEmbeddedIpv4(bytes);
    return classifyIpv4(embedded) ?? "ipv4-mapped";
  }

  if (isZeroPrefix && bytes[10] === 0 && bytes[11] === 0) {
    const embedded = readEmbeddedIpv4(bytes);
    return classifyIpv4(embedded) ?? "ipv4-mapped";
  }

  return null;
}

/**
 * Reads the trailing 32 bits of an IPv6 address as an IPv4 address.
 */
function readEmbeddedIpv4(bytes: number[]): number {
  return (
    (((bytes[12] << 24) >>> 0) +
      (bytes[13] << 16) +
      (bytes[14] << 8) +
      bytes[15]) >>>
    0
  );
}

/**
 * Classifies a host string that is an IP literal.
 *
 * @returns the reason the address is refused, or null when the host is a
 * public IP literal. Returns null for hostnames, which are resolved and
 * checked separately.
 */
export function classifyIpLiteral(host: string): BlockedReason | null {
  const trimmed = host.trim();

  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    const bytes = parseIpv6(trimmed.slice(1, -1));
    return bytes === null ? null : classifyIpv6(bytes);
  }

  // A bare IPv6 address contains colons, so it can never be an IPv4 literal.
  if (trimmed.includes(":")) {
    const bytes = parseIpv6(trimmed);
    return bytes === null ? null : classifyIpv6(bytes);
  }

  if (!/^[0-9a-fx.]+$/i.test(trimmed)) return null;
  if (!/[0-9]/.test(trimmed)) return null;

  const address = parseNumericIpv4(trimmed);
  if (address === null) return null;

  return classifyIpv4(address);
}

/**
 * Classifies any host: an IP literal, or a hostname known to resolve to a
 * blocked address.
 *
 * @returns the reason the host is refused, or null when it is acceptable.
 */
export function classifyHost(host: string): BlockedReason | null {
  const normalised = host.trim().toLowerCase().replace(/\.$/, "");

  if (normalised === "169.254.169.254") return "metadata";

  if (BLOCKED_HOSTNAMES.has(normalised)) {
    return BLOCKED_HOSTNAMES.get(normalised) ?? "loopback";
  }

  const literalReason = classifyIpLiteral(normalised);
  if (literalReason) return literalReason;

  return null;
}

/**
 * True when the host may be connected to.
 */
export function isHostAllowed(host: string): boolean {
  return classifyHost(host) === null;
}

/**
 * A user-facing explanation for a refused host.
 */
export function describeBlockedHost(host: string): string {
  const reason = classifyHost(host);
  if (!reason) return "";
  return `${host} cannot be monitored: ${BLOCKED_REASON_MESSAGES[reason]}.`;
}
