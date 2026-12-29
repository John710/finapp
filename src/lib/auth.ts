/**
 * FinApp — better-auth, wired to the same Drizzle database as the rest of the
 * app (the suite standard, as in HomeHub/Familee).
 *
 * Choices that keep the suite's existing data model intact:
 * - Logins are usernames, not emails: the username plugin signs in with the
 *   account's `username`, while the synthetic `email` better-auth requires
 *   is never shown or used for mail — there is no mail in FinApp.
 * - Ids stay numeric: `generateId: "serial"` lets the database generate the
 *   integer ids every foreign key already uses; better-auth hands them back
 *   as strings, callers convert with Number().
 * - Passwords stay bcrypt: the custom hash/verify means hashes recorded by
 *   the previous custom auth (copied into `account.password` by migration
 *   0001) keep verifying, and new passwords hash the same way.
 * - No public registration, on every creation path: the create-user hook is
 *   the single choke point (the first user becomes the administrator, later
 *   accounts need an invite — presented by the invite flow as a header, by
 *   OIDC as a cookie set by the start route), so an OAuth callback cannot
 *   mint an account invite-free. Internal server-side creation (setup,
 *   admin-created users) carries a private async context, never an HTTP header.
 */

import { AsyncLocalStorage } from "node:async_hooks";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { genericOAuth, twoFactor, username } from "better-auth/plugins";
import { and, count, eq } from "drizzle-orm";
import {
  accountEmailOptions,
  accountMailEnabled,
  accountVerification,
  sendAccountMail,
} from "@/lib/account-mail";
import { db, dialect } from "../db/index.ts";
import { dialectSchema, schema } from "../db/schema.ts";
import {
  ACCOUNT_LOGIN_MAX,
  ACCOUNT_LOGIN_MIN,
  hasAccountLoginCharacters,
  isAccountLogin,
  matchesInvitationEmail,
  normalizeAccountEmail,
} from "./account-login.ts";
import { passwordTooLong } from "./credentials.ts";
import { acquireDbLock } from "./db-lock.ts";
import { env, oidcEnabled, oidcProviderName } from "./env.ts";
import type { InviteCreation } from "./invite-lease.ts";
import { canCreateAccount } from "./oidc.ts";
import { oidcDiscoveryUrl, oidcProfileName } from "./oidc-profile.ts";
import { hasPasswordCredential } from "./password-credential.ts";
import { NEW_PASSWORD_MAX, NEW_PASSWORD_MIN } from "./profile-contract.ts";
import { proxyIpOptions } from "./proxy-ip.ts";
import { inviteCreationGuard, reserveInvite, usableInvite } from "./server/invites.ts";

const internalCreation = new AsyncLocalStorage<boolean>();

type CreationContext = {
  finappInviteCreation?: InviteCreation<number, number>;
  finappSetupRelease?: () => Promise<void>;
};

function registrationClosed(): APIError {
  return APIError.from("FORBIDDEN", {
    code: "REGISTRATION_CLOSED",
    message: "Registration is closed: an invitation is required",
  });
}

async function fenceInviteUser(userId: string | number, context: unknown) {
  const state = (context as CreationContext | undefined)?.finappInviteCreation;
  if (state && !(await inviteCreationGuard.fence(state, Number(userId))))
    throw registrationClosed();
}

/** The invite code a creation carries: invite header first, then the OIDC invite cookie. */
function inviteCodeFromHeaders(headers: Headers | undefined): string | null {
  const header = headers?.get("x-finapp-invite")?.trim();
  if (header) return header;
  const cookie = headers?.get("cookie") ?? "";
  const match = cookie.match(/(?:^|;\s*)finapp_oidc_invite=([^;]+)/);
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

const { OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET } = env;

const oidcPlugin =
  oidcEnabled && OIDC_ISSUER && OIDC_CLIENT_ID && OIDC_CLIENT_SECRET
    ? genericOAuth({
        config: [
          {
            providerId: "oidc",
            name: oidcProviderName,
            // OIDC_ISSUER is the provider's base issuer URL; better-auth wants
            // the discovery document URL, derived in lib/oidc.ts. The callback
            // to register at the provider is `<BETTER_AUTH_URL>/api/auth/callback/oidc`.
            discoveryUrl: oidcDiscoveryUrl(OIDC_ISSUER),
            clientId: OIDC_CLIENT_ID,
            clientSecret: OIDC_CLIENT_SECRET,
            scopes: ["openid", "profile", "email"],
            // Providers vary in which profile claims they send; the user name
            // is mandatory locally, and a username claim becomes the login.
            mapProfileToUser: (profile) => {
              const name = oidcProfileName(profile);
              const preferred =
                typeof profile.preferred_username === "string" && profile.preferred_username.trim()
                  ? profile.preferred_username.trim()
                  : undefined;
              return {
                ...(name ? { name } : {}),
                ...(preferred ? { username: preferred } : {}),
              };
            },
          },
        ],
      })
    : undefined;

export function createAuth() {
  const secret = env.BETTER_AUTH_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error(
      "BETTER_AUTH_SECRET is not set or shorter than 32 characters; generate one (e.g. openssl rand -hex 32)",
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
    ...(accountMailEnabled ? { emailVerification: accountVerification } : {}),
    emailAndPassword: {
      ...(accountMailEnabled
        ? {
            revokeSessionsOnPasswordReset: true,
            sendResetPassword: async ({ user, url }: { user: { email: string }; url: string }) =>
              sendAccountMail(user.email, url, "reset"),
          }
        : {}),
      enabled: true,
      minPasswordLength: NEW_PASSWORD_MIN,
      maxPasswordLength: NEW_PASSWORD_MAX,
      password: {
        hash: async (password: string) => bcrypt.hash(password, 12),
        verify: async ({ password, hash }: { password: string; hash: string }) =>
          bcrypt.compare(password, hash),
      },
    },
    account: {
      accountLinking: {
        enabled: true,
        // Local accounts carry synthetic, unverified emails, so requiring
        // local verification would block every OIDC sign-in. Implicit
        // linking instead trusts the provider's `email_verified` claim
        // alone (better-auth does not accept an unverified provider email
        // for an untrusted provider). Weaker "trusted provider" linking
        // for "oidc" is deliberately not enabled.
        requireLocalEmailVerified: false,
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (
          ctx.path === "/change-email" &&
          (typeof ctx.body?.newEmail !== "string" || !normalizeAccountEmail(ctx.body.newEmail))
        ) {
          throw APIError.from("BAD_REQUEST", { code: "INVALID_EMAIL", message: "Invalid email" });
        }
        if (ctx.path === "/sign-up/email" && internalCreation.getStore() !== true) {
          if (typeof ctx.body?.username !== "string" || !isAccountLogin(ctx.body.username)) {
            throw APIError.from("BAD_REQUEST", {
              code: "INVALID_USERNAME",
              message: "Invalid username",
            });
          }
          if (typeof ctx.body?.email !== "string" || !normalizeAccountEmail(ctx.body.email)) {
            throw APIError.from("BAD_REQUEST", { code: "INVALID_EMAIL", message: "Invalid email" });
          }
        }
        const proposedPassword =
          ctx.path === "/sign-up/email"
            ? ctx.body?.password
            : ["/change-password", "/set-password", "/reset-password"].includes(ctx.path ?? "")
              ? ctx.body?.newPassword
              : undefined;
        if (typeof proposedPassword === "string" && passwordTooLong(proposedPassword)) {
          throw APIError.from("BAD_REQUEST", {
            code: "PASSWORD_TOO_LONG",
            message: "Password exceeds the storage limit",
          });
        }
        if (ctx.path !== "/unlink-account" || typeof ctx.body?.accountId !== "string") return;
        const id = Number(ctx.body.accountId);
        if (!Number.isSafeInteger(id) || id < 1) return;
        const session = await getSessionFromCtx(ctx);
        if (!session) return;
        const userId = Number(session.user.id);
        const account = schema.account;
        const [target] = await db
          .select({ provider: account.providerId })
          .from(account)
          .where(and(eq(account.id, id), eq(account.userId, userId)))
          .limit(1);
        if (target?.provider === "oidc" && !(await hasPasswordCredential(userId))) {
          throw APIError.from("FORBIDDEN", {
            code: "PASSWORD_CREDENTIAL_REQUIRED",
            message: "A password credential is required before unlinking OIDC",
          });
        }
      }),
      after: createAuthMiddleware(async (ctx) => {
        const bag = ctx.context as CreationContext;
        // Runs for both email signup and OAuth callbacks. Successful user
        // creation already committed/deleted its claim in the database hook.
        if (bag.finappInviteCreation) {
          await inviteCreationGuard.settle(bag.finappInviteCreation);
          delete bag.finappInviteCreation;
        }
        if (bag.finappSetupRelease) {
          await bag.finappSetupRelease();
          delete bag.finappSetupRelease;
        }
      }),
    },
    databaseHooks: {
      account: {
        create: {
          before: async (account, ctx) => {
            await fenceInviteUser(account.userId, ctx?.context);
            return { data: account };
          },
        },
      },
      session: {
        create: {
          before: async (session, ctx) => {
            await fenceInviteUser(session.userId, ctx?.context);
            return { data: session };
          },
        },
      },
      user: {
        create: {
          before: async (userRecord, ctx) => {
            const headers = ctx?.headers;
            // Only createUserAccount can grant this capability. Incoming HTTP
            // headers cannot authorize internal setup or admin-created users.
            if (internalCreation.getStore() === true) {
              return { data: userRecord };
            }
            const countUsers = async () => {
              const [row] = await db.select({ value: count() }).from(schema.users);
              return row?.value ?? 0;
            };
            let userCount = await countUsers();
            if (userCount === 0) {
              // The first-admin claim is serialized in the database (server/db-lock.ts,
              // the HomeHub pattern): hold the lease from the re-count until the after
              // hook releases it, so two racing first sign-ins cannot both be admins.
              const release = await acquireDbLock("initial-setup");
              userCount = await countUsers();
              if (userCount > 0) {
                // Another process won the setup while we waited; nothing to serialize.
                await release();
              } else {
                const bag = ctx?.context as CreationContext | undefined;
                if (bag) {
                  bag.finappSetupRelease = release;
                } else {
                  await release();
                  throw APIError.from("FORBIDDEN", {
                    code: "REGISTRATION_CLOSED",
                    message: "Setup requires a request context",
                  });
                }
                return { data: { ...userRecord, role: "admin", bootstrapKey: "initial-admin" } };
              }
            }
            const code = inviteCodeFromHeaders(headers);
            const inv = code ? await usableInvite(code) : null;
            // The single choke point for account creation (see the header
            // note): without an invite the OAuth callback would mint an
            // account for anyone the provider lets in.
            if (!canCreateAccount(userCount, inv?.role ?? null) || !inv) {
              throw APIError.from("FORBIDDEN", {
                code: "REGISTRATION_CLOSED",
                message: "Registration is closed: an invitation is required",
              });
            }
            const bag = ctx?.context as CreationContext | undefined;
            if (!matchesInvitationEmail(inv.email, userRecord.email)) {
              throw APIError.from("FORBIDDEN", {
                code: "INVITATION_EMAIL_MISMATCH",
                message: "This invitation was issued to a different email address",
              });
            }
            const claim = bag ? await reserveInvite(inv.id) : null;
            if (!claim || !bag) {
              throw APIError.from("FORBIDDEN", {
                code: "REGISTRATION_CLOSED",
                message: "Registration is closed: an invitation is required",
              });
            }
            bag.finappInviteCreation = { claim, identity: userRecord.email };
            return { data: { ...userRecord, role: inv.role === "admin" ? "admin" : "user" } };
          },
          after: async (createdUser, ctx) => {
            const bag = ctx?.context as CreationContext | undefined;
            if (bag?.finappInviteCreation) {
              if (!bag.finappInviteCreation.rejected) await fenceInviteUser(createdUser.id, bag);
              await inviteCreationGuard.settle(bag.finappInviteCreation);
              delete bag.finappInviteCreation;
            }
            if (bag?.finappSetupRelease) {
              await bag.finappSetupRelease();
              delete bag.finappSetupRelease;
            }
          },
        },
      },
    },
    plugins: [
      username({
        minUsernameLength: ACCOUNT_LOGIN_MIN,
        maxUsernameLength: ACCOUNT_LOGIN_MAX,
        usernameValidator: hasAccountLoginCharacters,
      }),
      // allowPasswordless lets an OIDC-only account (no local password)
      // manage 2FA; OIDC sign-ins themselves rely on the provider's login.
      twoFactor({ issuer: "FinApp", allowPasswordless: true }),
      ...(oidcPlugin ? [oidcPlugin] : []),
    ],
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
      changeEmail: accountEmailOptions,
      modelName: "users",
      additionalFields: {
        role: {
          type: "string",
          required: false,
          defaultValue: "user",
          input: false,
        },
        bootstrapKey: { type: "string", required: false, input: false, returned: false },
      },
    },
    advanced: {
      ipAddress: proxyIpOptions(env.TRUSTED_PROXIES),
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
 * better-auth so the credential lands in `account` and the username in
 * `users.username`. A synthetic email remains available for legacy internal
 * callers. Returns the numeric user id.
 * Throws better-auth's APIError on a duplicate username.
 *
 * `inviteCode` presents the invitation the create-user hook consumes;
 * `internalCreate` marks admin-created accounts (the hook lets them pass).
 */
export async function createUserAccount(input: {
  login: string;
  email?: string;
  password: string;
  language?: string;
  role?: string;
  inviteCode?: string;
  internalCreate?: boolean;
  /** Marks the account with the one-time bootstrap key (first-run setup). */
  bootstrap?: boolean;
}): Promise<number> {
  const headers = new Headers();
  if (input.inviteCode) headers.set("x-finapp-invite", input.inviteCode);
  const created = await internalCreation.run(input.internalCreate === true, () =>
    auth.api.signUpEmail({
      body: {
        name: input.login,
        email: input.email ?? `u${crypto.randomUUID()}@finapp.invalid`,
        username: input.login,
        password: input.password,
      },
      headers,
    }),
  );
  const userId = Number(created.user.id);
  const patch: Partial<typeof schema.users.$inferInsert> = {};
  if (input.language) patch.language = input.language;
  if (input.role) patch.role = input.role;
  if (input.bootstrap) patch.bootstrapKey = "initial-admin";
  if (Object.keys(patch).length > 0) {
    await db.update(schema.users).set(patch).where(eq(schema.users.id, userId));
  }
  return userId;
}
