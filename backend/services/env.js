/**
 * FinApp backend — the environment, validated per variable on first read.
 *
 * The one place that knows the variable names and their defaults: modules read settings from
 * here instead of reaching for process.env themselves. Validation is lazy and per variable on
 * purpose — the unit tests set variables (JWT_SECRET, DATABASE_URL) before importing the module
 * under test, and several plugins already validated their own secret at import or first use;
 * reading through these getters preserves that timing exactly, while a malformed value still
 * fails with the variable's name (never its value). Defaults mirror what the call sites used
 * before this module existed, so behavior does not change. JWT_SECRET and ENCRYPTION_KEY stay
 * plain strings here: their strength rules (length, placeholder, hex shape) belong to the
 * auth plugin and the crypto service, which keep validating them as before.
 */
import { z } from 'zod'

const fields = {
  PORT: z.string().optional().transform(value => parseInt(value || '6253', 10)),
  NODE_ENV: z.string().default('development'),
  LOG_LEVEL: z.string().optional(),
  TRUSTED_PROXIES: z.string().optional(),
  ALLOWED_ORIGINS: z.string().optional(),
  DATABASE_URL: z.string({ error: 'DATABASE_URL is not set' }).min(1, 'DATABASE_URL is not set'),
  DATABASE_SSL: z.string().optional().transform(value => value === 'true'),
  DATABASE_SSL_REJECT_UNAUTHORIZED: z.string().optional(),
  JWT_SECRET: z.string().optional(),
  JWT_ACCESS_TTL: z.string().default('15m'),
  JWT_REFRESH_TTL: z.string().default('30d'),
  DEFAULT_LANG: z.string().optional(),
  ENCRYPTION_KEY: z.string().optional(),
  COINGECKO_API_KEY: z.string().optional(),
  PUSH_SEND_TIMEOUT: z.string().optional().transform(value => parseInt(value || '10000', 10)),
  SHOUTRRR_BLOCK_PRIVATE_TARGETS: z.string().optional(),
  SHOUTRRR_ALLOWED_HOSTS: z.string().optional(),
  GITHUB_REPOSITORY: z.string().default('John710/finapp')
}

const cache = new Map()

export const env = new Proxy({}, {
  get(_target, prop) {
    if (typeof prop !== 'string' || !(prop in fields)) return undefined
    // Cached per raw value: a variable a test (or a reload) changes is re-parsed, so reads
    // stay live without re-validating on every access in production.
    const raw = process.env[prop]
    const hit = cache.get(prop)
    if (hit && hit.raw === raw) return hit.value
    const parsed = fields[prop].safeParse(raw)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      throw new Error(`[env] Invalid environment variable: ${issue?.path.join('.')} — ${issue?.message}`)
    }
    cache.set(prop, { raw, value: parsed.data })
    return parsed.data
  }
})
