/**
 * FinApp — a minimal in-memory rate limiter for the credential routes
 * (login, password change, 2FA setup): one counter per key per window,
 * replacement for the former Fastify rate-limit plugin config. Single
 * instance by design, like better-auth's memory rate limiting.
 */
import { env } from "./env.ts";
import { clientIp as proxyClientIp } from "./proxy-ip.ts";
import { FixedWindowCounter } from "./rate-limit-store.ts";

const windows = new FixedWindowCounter();

export function rateLimited(key: string, max = 10, windowMs = 60_000): boolean {
  return windows.reserve(key, windowMs) > max;
}

/** Forwarded addresses identify a client only with explicit proxy trust. */
export function clientIp(headers: Headers): string {
  return proxyClientIp(headers, env.TRUSTED_PROXIES);
}
