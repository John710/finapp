import { z } from "zod";

export const ACCOUNT_LOGIN_MIN = 3;
export const ACCOUNT_LOGIN_MAX = 30;
export const ACCOUNT_EMAIL_MAX = 191;

export function hasAccountLoginCharacters(value: string) {
  return value.length > 0 && !/[^A-Za-z0-9_.]/.test(value);
}

export function isAccountLogin(value: string) {
  return (
    value.length >= ACCOUNT_LOGIN_MIN &&
    value.length <= ACCOUNT_LOGIN_MAX &&
    hasAccountLoginCharacters(value)
  );
}

const emailAddress = z.email().max(ACCOUNT_EMAIL_MAX);

export function normalizeAccountEmail(value: string) {
  const email = value.trim().toLowerCase();
  return !email.endsWith("@finapp.invalid") && emailAddress.safeParse(email).success ? email : null;
}

export function matchesInvitationEmail(invitedEmail: string | null, suppliedEmail: string) {
  return invitedEmail === null || invitedEmail === suppliedEmail.trim().toLowerCase();
}
