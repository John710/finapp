/**
 * FinApp — a minimal in-memory rate limiter for the credential routes
 * (login, password change, 2FA setup): one counter per key per window,
 * replacement for the former Fastify rate-limit plugin config. Single
 * instance by design, like better-auth's memory rate limiting.
 */
const windows = new Map<string, { count: number; resetAt: number }>();

export function rateLimited(key: string, max = 10, windowMs = 60_000): boolean {
  const now = Date.now();
  const entry = windows.get(key);
  if (!entry || entry.resetAt <= now) {
    windows.set(key, { count: 1, resetAt: now + windowMs });
    return false;
  }
  entry.count += 1;
  return entry.count > max;
}

/** The client ip behind the proxy (Traefik sets the forwarded headers). */
export function clientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || "unknown";
  return headers.get("x-real-ip") || "unknown";
}
