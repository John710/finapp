/**
 * Shared suite proxy policy. Forwarded addresses are ignored until the operator
 * explicitly lists trusted proxy IPs/CIDRs. The origin must be reachable only
 * through proxies that overwrite or append the real sender to X-Forwarded-For.
 * Better-auth owns chain traversal and IPv6 normalization for all consumers.
 */
import { isIP } from "node:net";
import { getIP } from "better-auth/api";

export function proxyIpOptions(value: string) {
  const trustedProxies = value
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  for (const proxy of trustedProxies) {
    const [address = "", prefix, extra] = proxy.split("/");
    const version = isIP(address);
    if (
      !version ||
      extra !== undefined ||
      (prefix !== undefined &&
        (!/^\d+$/.test(prefix) || Number(prefix) > (version === 4 ? 32 : 128)))
    )
      throw new Error("TRUSTED_PROXIES must contain IP addresses or CIDR ranges");
  }
  return {
    trustedProxies,
    ipAddressHeaders: trustedProxies.length ? ["x-forwarded-for"] : [],
  };
}

export function clientIp(headers: Headers, trustedProxyValue: string): string {
  const options = proxyIpOptions(trustedProxyValue);
  if (!options.trustedProxies.length) return "unknown";
  const forwarded = headers.get("x-forwarded-for");
  // Reject malformed chains before the library's development-only localhost fallback.
  if (!forwarded || forwarded.split(",").some((address) => !isIP(address.trim()))) return "unknown";
  return getIP(headers, { advanced: { ipAddress: options } }) ?? "unknown";
}
