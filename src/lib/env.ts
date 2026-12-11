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
 * (see db/dialect.ts). ENCRYPTION_KEY stays a plain string here: its
 * strength rule belongs to the crypto service.
 */
import { z } from "zod";

const envSchema = z.object({
  PORT: z
    .string()
    .optional()
    .transform((value) => Number.parseInt(value || "6253", 10)),
  NODE_ENV: z.string().default("development"),
  DATABASE_URL: z.string().min(1).default("file:./data/finapp.db"),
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
