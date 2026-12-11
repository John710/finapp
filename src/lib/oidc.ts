/**
 * FinApp — pure helpers for the OIDC (`genericOAuth`) sign-in.
 *
 * Kept free of env/db imports so the decision logic is unit-testable:
 * how an issuer turns into a discovery URL, how a display name is picked
 * from provider claims, and who is allowed to create an account at all.
 * (The suite pattern from HomeHub's lib/oidc.ts.)
 */

/** The discovery document path OIDC providers publish under their issuer. */
const DISCOVERY_PATH = "/.well-known/openid-configuration";

/**
 * Turns the configured issuer into the URL better-auth fetches discovery from.
 *
 * `OIDC_ISSUER` holds the issuer itself (`https://auth.example.com`, a Keycloak
 * `…/realms/<realm>`, an Authentik `…/application/o/<slug>/`) — the address an
 * operator copies from the provider. better-auth's `discoveryUrl` expects the
 * discovery document URL, so the well-known path is appended unless the value
 * already is the document URL.
 */
export function oidcDiscoveryUrl(issuer: string): string {
  const base = issuer.trim().replace(/\/+$/, "");
  return base.endsWith(DISCOVERY_PATH) ? base : `${base}${DISCOVERY_PATH}`;
}

/** A claim value as a non-empty string, or undefined. */
function claimString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/**
 * Picks the display name for an OIDC profile.
 *
 * Providers differ in what they send with the `profile` scope: some return
 * only `preferred_username`, others only `given_name`. Falls back to the
 * email local part so the mandatory user name is never empty.
 */
export function oidcProfileName(profile: Record<string, unknown>): string | undefined {
  const direct =
    claimString(profile.name) ??
    claimString(profile.preferred_username) ??
    claimString(profile.nickname);
  if (direct) return direct;
  const given = claimString(profile.given_name);
  const family = claimString(profile.family_name);
  const combined = [given, family].filter(Boolean).join(" ");
  if (combined) return combined;
  const email = claimString(profile.email);
  return email?.split("@")[0] || undefined;
}

/**
 * Whether a new account may be created.
 *
 * FinApp has no public registration: the first user (created through the
 * setup form or the first OIDC sign-in) becomes the administrator, and every
 * later account needs a valid invite. This is the single rule behind the
 * sign-up gate, enforced in the create-user hook so it also covers accounts
 * the OAuth callback would create — those never pass through the sign-up
 * endpoint the plugin hook watches.
 */
export function canCreateAccount(userCount: number, inviteRole: string | null): boolean {
  return userCount === 0 || inviteRole !== null;
}

/** The linked-account facts the profile page needs, from better-auth's account list. */
export interface LinkedAccountInfo {
  hasPassword: boolean;
  oidcLinkedAccountId?: string;
}

/** Picks the credential/OIDC facts out of a linked-accounts list. */
export function linkedAccountInfo(
  accounts: readonly { id: string; providerId: string }[],
): LinkedAccountInfo {
  const oidc = accounts.find((a) => a.providerId === "oidc");
  return {
    hasPassword: accounts.some((a) => a.providerId === "credential"),
    oidcLinkedAccountId: oidc?.id,
  };
}
