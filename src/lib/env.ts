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
import {
  oidcConfigured,
  optionalHttpUrl,
  optionalTrimmed,
  parsePositiveInteger,
} from "./env-parsers.mjs";

const envSchema = z.object({
  PORT: z
    .string()
    .optional()
    .transform((value) => parsePositiveInteger(value, 6253, "PORT", 65535)),
  NODE_ENV: z.string().default("development"),
  AUTH_SMTP_URL: z
    .string()
    .url()
    .regex(/^smtps?:\/\//)
    .or(z.literal(""))
    .optional(),
  AUTH_SMTP_FROM: z.string().optional(),
  DATABASE_URL: z.string().min(1).default("file:./data/finapp.db"),
  DATA_DIR: z.string().optional(),
  BETTER_AUTH_SECRET: z.string().optional(),
  BETTER_AUTH_URL: z
    .string()
    .optional()
    .transform((value) => optionalHttpUrl(value, "BETTER_AUTH_URL")),
  // Additional browser origins allowed to call the mutating API (comma-separated), on
  // top of BETTER_AUTH_URL; empty trusts only the site's own host (see
  // server/mutation-origin.ts, the HomeHub pattern).
  TRUSTED_ORIGINS: z.string().default(""),
  // Only proxies that overwrite/append the real sender to X-Forwarded-For.
  // Empty ignores forwarded IPs for authentication and route rate limits.
  TRUSTED_PROXIES: z.string().default(""),
  // The issuer base URL of the identity provider; the discovery document URL
  // is derived from it (lib/oidc.ts). All three OIDC values are set together
  // or not at all — checked below, so a half-configured provider fails loudly
  // instead of silently leaving the sign-in button missing.
  OIDC_ISSUER: z
    .string()
    .optional()
    .transform((value) => optionalHttpUrl(value, "OIDC_ISSUER")),
  OIDC_CLIENT_ID: z.string().optional().transform(optionalTrimmed),
  OIDC_CLIENT_SECRET: z.string().optional().transform(optionalTrimmed),
  // Button label on the sign-in screens; the issuer settings above decide
  // whether the button exists at all.
  OIDC_PROVIDER_NAME: z.string().optional().transform(optionalTrimmed),
  DEFAULT_LANG: z.string().optional(),
  ENCRYPTION_KEY: z.string().optional(),
  COINGECKO_API_KEY: z.string().optional(),
  PUSH_SEND_TIMEOUT: z
    .string()
    .optional()
    .transform((value) => parsePositiveInteger(value, 10000, "PUSH_SEND_TIMEOUT", 2147483647)),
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

/** OIDC is on only when the whole trio is set; a partial set is a misconfiguration. */
/** Whether the identity provider sign-in is configured. */
export const oidcEnabled = oidcConfigured(env);

/** The provider name shown on the OIDC button. */
export const oidcProviderName = env.OIDC_PROVIDER_NAME ?? "OIDC";
