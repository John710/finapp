/**
 * FinApp backend — the environment, validated eagerly at import.
 *
 * The one place that knows the variable names and their defaults: modules read
 * settings from here instead of reaching for process.env themselves. Parsing
 * happens once, when the module is first imported; a malformed value fails
 * with the variable's name (never its value). Defaults mirror what the call
 * sites used before this module existed, so behavior does not change.
 * DATABASE_URL is optional: unset (or a `file:` path) selects SQLite, the
 * zero-config default; `postgres://...` and `mysql://...` pick their drivers
 * (see db/dialect.ts). JWT_SECRET and ENCRYPTION_KEY stay plain strings here:
 * their strength rules belong to the auth plugin and the crypto service.
 */
import { z } from "zod";

const envSchema = z.object({
  PORT: z
    .string()
    .optional()
    .transform((value) => Number.parseInt(value || "6253", 10)),
  NODE_ENV: z.string().default("development"),
  LOG_LEVEL: z.string().optional(),
  TRUSTED_PROXIES: z.string().optional(),
  ALLOWED_ORIGINS: z.string().optional(),
  DATABASE_URL: z.string().min(1).default("file:./data/finapp.db"),
  DATABASE_SSL: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  DATABASE_SSL_REJECT_UNAUTHORIZED: z.string().optional(),
  JWT_SECRET: z.string().optional(),
  JWT_ACCESS_TTL: z.string().default("15m"),
  JWT_REFRESH_TTL: z.string().default("30d"),
  BETTER_AUTH_SECRET: z.string().optional(),
  BETTER_AUTH_URL: z.string().optional(),
  DEFAULT_LANG: z.string().optional(),
  ENCRYPTION_KEY: z.string().optional(),
  COINGECKO_API_KEY: z.string().optional(),
  PUSH_SEND_TIMEOUT: z
    .string()
    .optional()
    .transform((value) => Number.parseInt(value || "10000", 10)),
  // SSRF guard for user-supplied fetch targets (shoutrrr webhooks), as in
  // HomeHub: loopback/link-local are always blocked; RFC1918/CGNAT need this
  // switch or an ALLOWED_HOSTS entry (host/IP/CIDR, comma-separated).
  ALLOW_PRIVATE_NETWORKS: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  ALLOWED_HOSTS: z.string().default(""),
  GITHUB_REPOSITORY: z.string().default("John710/finapp"),
});

export type Env = z.infer<typeof envSchema>;

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  const issue = parsed.error.issues[0];
  throw new Error(
    `[env] Invalid environment variable: ${issue?.path.join(".")} — ${issue?.message}`,
  );
}

export const env: Env = parsed.data;

/** List of allowed hosts/subnets for the SSRF allowlist (see server/ssrf.ts). */
export const allowedHosts: string[] = env.ALLOWED_HOSTS.split(",")
  .map((h) => h.trim().toLowerCase())
  .filter(Boolean);
