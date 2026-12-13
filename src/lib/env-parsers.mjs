/** Shared suite environment parsers; errors name settings but never echo their values. */

/**
 * @param {string | undefined} value
 * @param {number} fallback
 * @param {string} name
 * @param {number} [maximum]
 */
export function parsePositiveInteger(value, fallback, name, maximum = Number.MAX_SAFE_INTEGER) {
  const text = value?.trim();
  if (!text) return fallback;
  const parsed = Number(text);
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(parsed) || parsed < 1 || parsed > maximum) {
    throw new Error(`[env] ${name} must be an integer between 1 and ${maximum}`);
  }
  return parsed;
}

/** @param {string | undefined} value */
export function optionalTrimmed(value) {
  return value?.trim() || undefined;
}

/** @param {string | undefined} value @param {string} name */
export function optionalHttpUrl(value, name) {
  const text = optionalTrimmed(value);
  if (!text) return undefined;
  try {
    const url = new URL(text);
    if (url.protocol === "http:" || url.protocol === "https:") return text;
  } catch {
    // Invalid URL syntax is reported below without including its contents.
  }
  throw new Error(`[env] ${name} must be an http(s) URL`);
}

/** @param {{OIDC_ISSUER?: string, OIDC_CLIENT_ID?: string, OIDC_CLIENT_SECRET?: string}} config */
export function oidcConfigured(config) {
  const count = [config.OIDC_ISSUER, config.OIDC_CLIENT_ID, config.OIDC_CLIENT_SECRET].filter(
    Boolean,
  ).length;
  if (count !== 0 && count !== 3)
    throw new Error(
      "[env] OIDC_ISSUER, OIDC_CLIENT_ID and OIDC_CLIENT_SECRET must be set together (or none)",
    );
  return count === 3;
}
