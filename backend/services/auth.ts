/**
 * FinApp — better-auth, wired to the same Drizzle database as the rest of the
 * app (the suite standard, as in HomeHub/Familee).
 *
 * Choices that keep the suite's existing data model intact:
 * - Logins are usernames, not emails: the username plugin signs in with the
 *   account's `username` (backfilled from the legacy `login` column), while
 *   the synthetic `email` better-auth requires is never shown or used for
 *   mail — there is no mail in FinApp.
 * - Ids stay numeric: `generateId: "serial"` lets the database generate the
 *   integer ids every foreign key already uses; better-auth hands them back
 *   as strings, callers convert with Number().
 * - Passwords stay bcrypt: the custom hash/verify means hashes recorded by
 *   the previous custom auth (copied into `account.password` by migration
 *   0001) keep verifying, and new passwords hash the same way.
 */
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { twoFactor, username } from "better-auth/plugins";
import { eq } from "drizzle-orm";
import { db, dialect } from "../db/index.ts";
import { dialectSchema, schema } from "../db/schema.ts";
import { env } from "./env.ts";

export function createAuth() {
  const secret = env.BETTER_AUTH_SECRET ?? env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error(
      "BETTER_AUTH_SECRET (or the transitional JWT_SECRET) is not set or shorter than 32 characters; generate one (e.g. openssl rand -hex 32)",
    );
  }
  return betterAuth({
    appName: "FinApp",
    secret,
    ...(env.BETTER_AUTH_URL ? { baseURL: env.BETTER_AUTH_URL } : {}),
    database: drizzleAdapter(db, {
      provider: dialect,
      schema: dialectSchema,
    }),
    emailAndPassword: {
      enabled: true,
      password: {
        hash: async (password: string) => bcrypt.hash(password, 12),
        verify: async ({ password, hash }: { password: string; hash: string }) =>
          bcrypt.compare(password, hash),
      },
    },
    plugins: [username(), twoFactor({ issuer: "FinApp" })],
    session: {
      // The old refresh cookie lived 30 days; keep the same reach.
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
    },
    rateLimit: {
      enabled: true,
      window: 60,
      max: 100,
    },
    user: {
      modelName: "users",
    },
    advanced: {
      database: {
        generateId: "serial",
      },
    },
  });
}

export const auth = createAuth();
export type Auth = ReturnType<typeof createAuth>;

/**
 * Creates an account the way the legacy INSERT INTO users did, but through
 * better-auth so the credential lands in `account` (and the username in
 * `users.username`): a random synthetic email (never displayed, never used
 * for mail), the login mirrored into the legacy `login` column for the
 * routes not yet converted, plus language/role when given. Returns the
 * numeric user id. Throws better-auth's APIError on a duplicate username.
 */
export async function createUserAccount(input: {
  login: string;
  password: string;
  language?: string;
  role?: string;
}): Promise<number> {
  const created = await auth.api.signUpEmail({
    body: {
      name: input.login,
      email: `u${crypto.randomUUID()}@finapp.invalid`,
      username: input.login,
      password: input.password,
    },
  });
  const userId = Number(created.user.id);
  await db
    .update(schema.users)
    .set({
      login: input.login,
      ...(input.language ? { language: input.language } : {}),
      ...(input.role ? { role: input.role } : {}),
    })
    .where(eq(schema.users.id, userId));
  return userId;
}
