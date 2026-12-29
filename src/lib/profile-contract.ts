/** Shared profile DTOs and input validation; login and application roles are separate concerns. */
import { isAccountLogin } from "@/lib/account-login";

export type ProfileIdentity = {
  id: string | number;
  displayName: string;
  username: string | null;
  email: string | null;
  avatarUrl: string | null;
  preferredLocale: string | null;
};
export type ProfileSession = {
  id: string;
  current: boolean;
  device: string | null;
  ipAddress: string | null;
  createdAt: string;
  lastActiveAt: string;
};
export type ProfileCredentials = {
  hasPassword: boolean;
  oidcLinked: boolean;
  oidcAccountId: string | null;
  providerName: string | null;
  twoFactorEnabled: boolean;
};
export type ProfileApiKey = {
  id: string | number;
  name: string;
  last4: string | null;
  createdAt: string;
  lastUsedAt: string | null;
};
export class ProfileError extends Error {
  readonly status: number;

  constructor(status: number) {
    super("Profile request rejected");
    this.status = status;
  }
}
export function identityPatch(
  value: unknown,
  locales: readonly string[],
  usernameRequired = false,
) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ProfileError(400);
  const body = value as Record<string, unknown>;
  const patch: {
    name?: string;
    username?: string | null;
    displayUsername?: string | null;
    locale?: string | null;
  } = {};
  if (body.displayName !== undefined) {
    if (
      typeof body.displayName !== "string" ||
      !body.displayName.trim() ||
      body.displayName.trim().length > 100
    )
      throw new ProfileError(400);
    patch.name = body.displayName.trim();
  }
  if (body.username !== undefined) {
    if (body.username === null && !usernameRequired) {
      patch.username = null;
      patch.displayUsername = null;
    } else {
      if (typeof body.username !== "string" || !isAccountLogin(body.username))
        throw new ProfileError(400);
      patch.username = body.username.toLowerCase();
      patch.displayUsername = body.username;
    }
  }
  if (body.preferredLocale !== undefined) {
    if (body.preferredLocale === null) patch.locale = null;
    else if (typeof body.preferredLocale === "string" && locales.includes(body.preferredLocale))
      patch.locale = body.preferredLocale;
    else throw new ProfileError(400);
  }
  if (!Object.keys(patch).length) throw new ProfileError(400);
  return patch;
}
export function visibleEmail(email: string | null | undefined): string | null {
  return email && !email.toLowerCase().endsWith("@finapp.invalid") ? email : null;
}

export const AVATAR_MAX_BYTES = 1_048_576;
export const AVATAR_MIME_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;
export const NEW_PASSWORD_MIN = 12;
export const NEW_PASSWORD_MAX = 128;
