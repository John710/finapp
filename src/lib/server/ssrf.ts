/**
 * FinApp — SSRF protection for user-supplied fetch targets (notification
 * webhooks), ported from HomeHub's lib/ssrf.ts (the suite standard) with
 * FinApp's wider blocklist folded into the classifier:
 *
 *  - loopback, link-local and cloud metadata (169.254.169.254) are always
 *    blocked, whatever the settings;
 *  - private (RFC1918), CGNAT, site-local and benchmarking ranges are blocked
 *    while ALLOW_PRIVATE_NETWORKS=false and the address/host is not in
 *    ALLOWED_HOSTS (exact host or IP, or a CIDR subnet);
 *  - IPv4-embedded IPv6 forms (mapped, 6to4, NAT64) are classified by the
 *    embedded IPv4 address, so they cannot smuggle a private target past.
 */
import dns from "node:dns/promises";
import net from "node:net";
import { allowedHosts, env } from "../env";

export class SsrfError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SsrfError";
  }
}

type IpClass = "loopback" | "linklocal" | "private" | "cg" | "public" | "reserved";

function classifyIpv4(addr: string): IpClass {
  const parts = addr.split(".").map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) {
    return "reserved";
  }
  const [a, b, c] = parts as [number, number, number, number];
  if (a === 0 || a === 127) return "loopback";
  if (a === 169 && b === 254) return "linklocal"; // includes 169.254.169.254 (metadata)
  if (a === 10) return "private";
  if (a === 172 && b >= 16 && b <= 31) return "private";
  if (a === 192 && b === 168) return "private";
  if (a === 192 && b === 0 && c === 0) return "private"; // 192.0.0.0/24 special registry
  if (a === 198 && (b === 18 || b === 19)) return "private"; // 198.18.0.0/15 benchmarking
  if (a === 100 && b >= 64 && b <= 127) return "cg"; // CGNAT 100.64.0.0/10
  if (a >= 224) return "reserved";
  return "public";
}

/**
 * Expands IPv6 (including the compressed `::` form) into 8 groups of 16 bits.
 * Returns null if the address is malformed.
 */
function expandIpv6(addr: string): string[] | null {
  let zone = addr.split("%")[0] as string;
  // Mixed form like ::ffff:192.168.50.7 — convert the tail to hex.
  if (zone.includes(".")) {
    const lastColon = zone.lastIndexOf(":");
    const v4 = lastColon === -1 ? "" : zone.slice(lastColon + 1);
    if (!net.isIPv4(v4)) return null;
    const [a, b, c, d] = v4.split(".").map(Number) as [number, number, number, number];
    zone = `${zone.slice(0, lastColon + 1)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = zone.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? (halves[0] as string).split(":") : [];
  const tail = halves.length === 2 && halves[1] ? (halves[1] as string).split(":") : [];
  if (halves.length === 1 && head.length !== 8) return null;
  const missing = 8 - head.length - tail.length;
  if (missing < 0) return null;
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...tail];
  if (groups.length !== 8) return null;
  if (groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.map((g) => g.padStart(4, "0"));
}

/**
 * IPv4 address embedded in IPv6: `::ffff:a.b.c.d` (IPv4-mapped), `2002::/16`
 * (6to4) and `64:ff9b::/96` (NAT64 well-known prefix). Otherwise null.
 */
function embeddedIpv4(groups: string[]): string | null {
  const hex = groups.join("");
  const isMapped = hex.startsWith("00000000000000000000ffff");
  const isNat64 = hex.startsWith("0064ff9b0000000000000000");
  const is6to4 = hex.startsWith("2002");
  if (!isMapped && !isNat64 && !is6to4) return null;
  const offset = is6to4 ? 4 : 24;
  const octets = [0, 2, 4, 6].map((i) =>
    Number.parseInt(hex.slice(offset + i, offset + i + 2), 16),
  );
  if (octets.some((o) => !Number.isInteger(o))) return null;
  return octets.join(".");
}

function classifyIpv6(addr: string): IpClass {
  const groups = expandIpv6(addr);
  if (!groups) return "reserved";
  const embedded = embeddedIpv4(groups);
  if (embedded) return classifyIpv4(embedded);
  const first = Number.parseInt(groups[0] as string, 16);
  const second = Number.parseInt(groups[1] as string, 16);
  if (first === 0 && groups.slice(1).every((g) => g === "0000")) return "loopback"; // ::
  if (first === 0 && groups.slice(1, 7).every((g) => g === "0000") && groups[7] === "0001") {
    return "loopback"; // ::1
  }
  if ((first & 0xffc0) === 0xfe80) return "linklocal"; // fe80::/10
  if ((first & 0xffc0) === 0xfec0) return "private"; // fec0::/10 site-local (deprecated)
  if ((first & 0xfe00) === 0xfc00) return "private"; // fc00::/7 (ULA)
  if ((first & 0xff00) === 0xff00) return "reserved"; // ff00::/8 (multicast)
  if (first === 0x0100 && second === 0) return "reserved"; // 100::/64 discard-only
  if (first === 0x2001 && second === 0x0db8) return "reserved"; // 2001:db8::/32
  return "public";
}

function classifyIp(addr: string): IpClass {
  const normalized = addr.split("%")[0] as string; // strip the zone id from IPv6
  if (net.isIPv4(normalized)) return classifyIpv4(normalized);
  if (net.isIPv6(normalized)) return classifyIpv6(normalized);
  return "reserved";
}

/** Address width: 32 for IPv4, 128 for IPv6, null — not an address. */
function addrBits(addr: string): number | null {
  const normalized = addr.split("%")[0] as string;
  if (net.isIPv4(normalized)) return 32;
  if (net.isIPv6(normalized)) return 128;
  return null;
}

function addrToBigInt(addr: string): bigint | null {
  const normalized = addr.split("%")[0] as string;
  if (net.isIPv4(normalized)) {
    const [a, b, c, d] = normalized.split(".").map(Number) as [number, number, number, number];
    return (BigInt(a) << 24n) | (BigInt(b) << 16n) | (BigInt(c) << 8n) | BigInt(d);
  }
  if (!net.isIPv6(normalized)) return null;
  const groups = expandIpv6(normalized);
  if (!groups) return null;
  let value = 0n;
  for (const g of groups) value = (value << 16n) | BigInt(Number.parseInt(g, 16));
  return value;
}

function ipInCidr(addr: string, cidr: string): boolean {
  const [base, prefixStr] = cidr.split("/");
  const prefix = Number(prefixStr);
  if (!base || !Number.isInteger(prefix) || prefix < 0) return false;
  const bits = addrBits(addr);
  const baseBits = addrBits(base);
  // Addresses of the same family can only be compared: IPv4 and IPv6 have different widths.
  if (bits === null || baseBits === null || bits !== baseBits || prefix > bits) return false;
  const a = addrToBigInt(addr);
  const b = addrToBigInt(base);
  if (a === null || b === null) return false;
  const shift = BigInt(bits - prefix);
  return a >> shift === b >> shift;
}

/** IPv4 embedded in an IPv6 address (mapped/NAT64/6to4), or null. */
function embeddedIpv4Of(addr: string): string | null {
  const normalized = addr.split("%")[0] as string;
  if (!net.isIPv6(normalized)) return null;
  const groups = expandIpv6(normalized);
  return groups ? embeddedIpv4(groups) : null;
}

/** Check an address against ALLOWED_HOSTS (hosts, IPs or CIDR subnets). */
function isAllowed(addr: string, hostname: string): boolean {
  // ::ffff:a.b.c.d — the same host as a.b.c.d, so an IPv4 subnet
  // from ALLOWED_HOSTS must also match such an address form.
  const embedded = embeddedIpv4Of(addr);
  for (const entry of allowedHosts) {
    if (entry === hostname) return true;
    if (entry.includes("/")) {
      if (ipInCidr(addr, entry)) return true;
      if (embedded && ipInCidr(embedded, entry)) return true;
    } else if (entry === addr || entry === embedded) {
      return true;
    }
  }
  return false;
}

/**
 * Check an already resolved address — without DNS. Throws SsrfError when the
 * address is forbidden. Called by the guarded fetch resolver at connect time,
 * so exactly the address the TCP connection uses is checked.
 */
export function assertAddressAllowed(addr: string, hostname: string): void {
  const cls = classifyIp(addr);
  if (cls === "loopback" || cls === "linklocal") {
    throw new SsrfError(`Address ${addr} is blocked (loopback/link-local)`);
  }
  if (
    (cls === "private" || cls === "cg") &&
    !env.ALLOW_PRIVATE_NETWORKS &&
    !isAllowed(addr, hostname)
  ) {
    throw new SsrfError(
      `Address ${addr} is private. Enable ALLOW_PRIVATE_NETWORKS or add it to ALLOWED_HOSTS`,
    );
  }
}

/**
 * Resolves a host and returns one allowed address — every address it answers
 * with must pass, so the caller (the notification gateway) can pin exactly the
 * checked address for its connection. Throws SsrfError otherwise.
 */
export async function resolveAllowedAddress(hostname: string): Promise<string> {
  const host = hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");

  let addresses: string[];
  if (net.isIP(host)) {
    addresses = [host];
  } else {
    try {
      addresses = (await dns.lookup(host, { all: true })).map((r) => r.address);
    } catch {
      throw new SsrfError(`Could not resolve host ${host}`);
    }
  }
  if (addresses.length === 0) {
    throw new SsrfError(`Host ${host} does not resolve to an address`);
  }
  for (const addr of addresses) {
    assertAddressAllowed(addr, host);
  }
  return addresses[0] as string;
}

/**
 * Checks a URL before the request: resolves the host and asserts every
 * address it answers with. Throws SsrfError if the address is forbidden.
 * Resolution failure is an error here (fail closed) — callers with
 * non-URL-shaped targets (shoutrrr token hosts) resolve separately.
 */
export async function assertUrlAllowed(urlStr: string): Promise<void> {
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    throw new SsrfError("Invalid URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new SsrfError(`Protocol is not allowed: ${parsed.protocol}`);
  }
  // URL.hostname for IPv6 literals comes in brackets: [::1] → ::1
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");

  let addresses: string[];
  if (net.isIP(hostname)) {
    addresses = [hostname];
  } else {
    try {
      addresses = (await dns.lookup(hostname, { all: true })).map((r) => r.address);
    } catch {
      throw new SsrfError(`Could not resolve host ${hostname}`);
    }
  }
  if (addresses.length === 0) {
    throw new SsrfError(`Host ${hostname} does not resolve to an address`);
  }

  for (const addr of addresses) {
    assertAddressAllowed(addr, hostname);
  }
}

/**
 * The shoutrrr-shaped check: for http(s) targets the full assertUrlAllowed;
 * for other schemes the "host" is often a token/service id the CLI maps to a
 * fixed public API, so an unresolvable host passes and only a literal or
 * resolvable private address blocks. Loopback/link-local block either way.
 */
export async function assertShoutrrrTargetAllowed(rawUrl: string): Promise<void> {
  let url: URL | null = null;
  let fallbackHost: string | null = null;
  try {
    url = new URL(String(rawUrl));
  } catch {
    // Shoutrrr service URLs pack credentials where a host/port would go
    // (telegram://<bot-id>:<token> is not a parseable URL at all). For
    // non-http schemes fall back to the authority's first segment as the
    // host candidate, kept as a plain string: round-tripping it through the
    // URL parser would normalize a numeric bot id into an inet_aton IPv4.
    // http(s) stays fail-closed above all.
    const fallback = String(rawUrl).match(/^[a-z][a-z0-9+.-]*:\/\/([^/:@?#]+)/i);
    const scheme = String(rawUrl).split(":")[0]?.toLowerCase() ?? "";
    if (!fallback || scheme === "http" || scheme === "https") {
      throw new SsrfError("Invalid URL");
    }
    fallbackHost = fallback[1] as string;
  }
  if (url && (url.protocol === "http:" || url.protocol === "https:")) {
    await assertUrlAllowed(rawUrl);
    return;
  }
  let host = (fallbackHost ?? url?.hostname ?? "").replace(/^\[|\]$/g, "");
  try {
    host = decodeURIComponent(host);
  } catch {
    throw new SsrfError("Invalid URL");
  }
  const hostname = host.toLowerCase().replace(/\.$/, "");
  // A purely numeric host in a non-http shoutrrr URL is a credential id
  // (telegram bot id), not a host: getaddrinfo would read it as an inet_aton
  // IP shorthand, which is not what the CLI will do with it.
  if (
    /^\d+$/.test(hostname) &&
    (fallbackHost !== null ||
      (url !== null && url.protocol !== "http:" && url.protocol !== "https:"))
  ) {
    return;
  }
  if (net.isIP(hostname)) {
    assertAddressAllowed(hostname, hostname);
    return;
  }
  let addresses: { address: string }[];
  try {
    addresses = await dns.lookup(hostname, { all: true, verbatim: true });
  } catch {
    return; // token-shaped host: the CLI talks to a fixed public API
  }
  for (const entry of addresses) {
    assertAddressAllowed(entry.address, hostname);
  }
}
