/**
 * FinApp — the account surface the web app speaks to, on top of better-auth.
 *
 * The web contract is unchanged from the custom-JWT era: POST /auth/login
 * takes {login, password, totp_code?} and answers 401 {totp_required: true}
 * when a second factor is due (the retry presents the code in the same
 * call), POST /auth/refresh restores the session on load, and /users/me
 * returns the same profile payload. Underneath, credentials, sessions and
 * TOTP are better-auth's (services/auth.ts); cookies are forwarded from its
 * responses verbatim.
 */
import crypto from "node:crypto";
import { and, desc, eq, ne } from "drizzle-orm";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import QRCode from "qrcode";
import { db } from "../db/index.ts";
import { schema } from "../db/schema.ts";
import { normalizeCookieHeader, toWebHeaders } from "../plugins/auth.ts";
import { auth } from "../services/auth.ts";
import { passwordTooLong } from "../services/credentials.js";
import { decrypt, encrypt } from "../services/crypto.js";
import { env } from "../services/env.ts";
import { errorBody, getReqLang, t } from "../services/i18n.js";
import { checkDuplicateNotification, notify } from "../services/notify.js";

// The notify service is still plugin-shaped JS (converted with its routes);
// call it through a loose local signature instead of its inferred one.
const notifyRaw = notify as unknown as (
  app: unknown,
  userId: number,
  payload: Record<string, unknown>,
) => Promise<void>;
const checkDuplicateRaw = checkDuplicateNotification as unknown as (
  app: unknown,
  opts: Record<string, unknown>,
) => Promise<boolean>;

// Rate limits of the credential-checking routes. Each route-level config gets
// a counter of its own (see server.js), separate from the general API limit.
const CREDENTIAL_RATE_LIMIT = { max: 10, timeWindow: "1 minute" };

// Secrets (shoutrrr urls embed tokens, coingecko keys are paid) are never
// returned to the client in full — only a masked preview plus a *_set flag.
const MASK = "••••";
function maskSecret(value: string | null): string | null {
  if (!value) return null;
  const str = String(value);
  return str.length <= 4 ? MASK : MASK + str.slice(-4);
}
function isMaskedSecret(value: unknown): boolean {
  return typeof value === "string" && value.startsWith(MASK);
}

type UserRow = typeof schema.users.$inferSelect;

function profilePayload(user: UserRow) {
  return {
    id: user.id,
    login: user.username ?? user.login,
    role: user.role || "user",
    language: user.language,
    base_currency: user.baseCurrency,
    coingecko_api_key: maskSecret(decrypt(user.coingeckoApiKey)),
    coingecko_api_key_set: Boolean(user.coingeckoApiKey),
    shoutrrr_url: maskSecret(decrypt(user.shoutrrrUrl)),
    shoutrrr_url_set: Boolean(user.shoutrrrUrl),
    vapid_public_key: user.vapidPublicKey,
    vapid_subject: user.vapidSubject,
    avatar_set: Boolean(user.avatar),
    totp_enabled: Boolean(user.twoFactorEnabled),
  };
}

async function getUserRow(userId: number): Promise<UserRow | undefined> {
  const rows = await db
    .select()
    .from(schema.users)
    .where(eq(schema.users.id, userId))
    .limit(1);
  return rows[0];
}

async function getUserLang(userId: number): Promise<string> {
  const row = await getUserRow(userId);
  return row?.language || env.DEFAULT_LANG || "en";
}

function getSetCookies(headers: Headers): string[] {
  const h = headers as unknown as { getSetCookie?: () => string[] };
  return typeof h.getSetCookie === "function" ? h.getSetCookie() : [];
}

function forwardCookies(reply: FastifyReply, headers: Headers): void {
  const cookies = getSetCookies(headers);
  if (cookies.length > 0) reply.header("set-cookie", cookies);
}

/** Request cookies overridden by the pairs a better-auth response just set. */
function mergeCookieHeader(request: FastifyRequest, fresh: Headers): string {
  const pairs = new Map<string, string>();
  const apply = (raw: string) => {
    const eqIndex = raw.indexOf("=");
    if (eqIndex > 0) pairs.set(raw.slice(0, eqIndex).trim(), raw.slice(eqIndex + 1).trim());
  };
  for (const part of (request.headers.cookie ?? "").split(";")) apply(part);
  for (const setCookie of getSetCookies(fresh)) apply(setCookie.split(";")[0] ?? "");
  return normalizeCookieHeader(
    [...pairs.entries()].map(([name, value]) => `${name}=${value}`).join("; "),
  );
}

function isApiStatus(err: unknown, status: number): boolean {
  if (typeof err !== "object" || err === null) return false;
  const e = err as { status?: unknown; statusCode?: unknown };
  return e.status === status || e.statusCode === status;
}

function dateText(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

async function authRoutes(fastify: FastifyInstance) {
  fastify.get(
    "/auth/setup-required",
    { config: { public: true } },
    async () => {
      const rows = await db.select({ id: schema.users.id }).from(schema.users).limit(1);
      return { required: rows.length === 0 };
    },
  );

  // Security notifications must never delay or fail the login response: the
  // duplicate check and the push/shoutrrr delivery run in the background.
  function notifyInBackground(
    userId: number,
    lang: string,
    opts: { entityId: string; titleKey: string; bodyKey: string; params: Record<string, string> },
  ) {
    (async () => {
      const dup = await checkDuplicateRaw(fastify, {
        userId,
        type: "login_failed",
        entityId: opts.entityId,
        hours: 1,
      });
      if (dup) return;
      await notifyRaw(fastify, userId, {
        type: "login_failed",
        title: t(opts.titleKey, {}, lang),
        message: t(opts.bodyKey, opts.params, lang),
        data: { entity_id: opts.entityId, url: "/settings" },
        channels: ["push", "shoutrrr"],
      });
    })().catch((err: unknown) => fastify.log.warn(err, "Security notification error"));
  }

  fastify.post(
    "/auth/login",
    {
      config: { public: true, rateLimit: CREDENTIAL_RATE_LIMIT },
      schema: {
        body: {
          type: "object",
          required: ["login", "password"],
          properties: {
            login: { type: "string", maxLength: 64 },
            password: { type: "string", maxLength: 128 },
            totp_code: { type: "string", maxLength: 8 },
            language: { type: "string", default: "en" },
          },
        },
      },
    },
    async (
      request: FastifyRequest<{
        Body: { login: string; password: string; totp_code?: string };
      }>,
      reply: FastifyReply,
    ) => {
      const { login, password } = request.body;
      const lang = getReqLang(request);
      fastify.log.info({ login, ip: request.ip }, "Login attempt");

      let signIn: { response: { user: { id: string }; twoFactorRedirect?: boolean }; headers: Headers };
      try {
        signIn = (await auth.api.signInUsername({
          body: { username: login, password },
          returnHeaders: true,
        })) as unknown as typeof signIn;
      } catch (err) {
        if (!isApiStatus(err, 401)) throw err;
        fastify.log.warn({ login, ip: request.ip, reason: "invalid_credentials" }, "Login failed");
        const known = await db
          .select({ id: schema.users.id, language: schema.users.language })
          .from(schema.users)
          .where(eq(schema.users.username, login))
          .limit(1);
        if (known[0]) {
          notifyInBackground(known[0].id, known[0].language || lang, {
            entityId: login,
            titleKey: "notifications.login_failed",
            bodyKey: "notifications.login_failed_body",
            params: { login, ip: request.ip || "unknown" },
          });
        }
        reply.code(401);
        return errorBody("auth.invalid_credentials", {}, lang);
      }

      const response = signIn.response;
      let userId: number;

      if (response.twoFactorRedirect) {
        // Second factor due: the client retries this same call with
        // totp_code; the two-factor cookie from this response carries the
        // half-authenticated sign-in into the verify call. Only the verify
        // response's cookies are forwarded on the code path (Fastify appends
        // set-cookie headers, and the sign-in response's cleared
        // session_token would shadow the real one for naive clients).
        const code = request.body.totp_code;
        if (!code) {
          forwardCookies(reply, signIn.headers);
          reply.code(401);
          return { ...errorBody("auth.totp_required", {}, lang), totp_required: true };
        }
        let verified: { response: { user: { id: string } }; headers: Headers };
        try {
          verified = (await auth.api.verifyTOTP({
            body: { code },
            headers: new Headers({ cookie: mergeCookieHeader(request, signIn.headers) }),
            returnHeaders: true,
          })) as unknown as typeof verified;
        } catch (err) {
          if (!isApiStatus(err, 401) && !isApiStatus(err, 400) && !isApiStatus(err, 403)) throw err;
          reply.code(401);
          return {
            ...errorBody("auth.invalid_totp_code", {}, lang),
            totp_required: true,
          };
        }
        forwardCookies(reply, verified.headers);
        userId = Number(verified.response.user.id);
      } else {
        forwardCookies(reply, signIn.headers);
        userId = Number(response.user.id);
      }

      fastify.log.info({ userId, login, ip: request.ip }, "Login successful");
      const user = await getUserRow(userId);
      if (!user) {
        reply.code(401);
        return errorBody("auth.invalid_credentials", {}, lang);
      }
      return { user: profilePayload(user) };
    },
  );

  fastify.post(
    "/auth/refresh",
    { config: { public: true } },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const lang = getReqLang(request);
      const sess = await auth.api.getSession({ headers: toWebHeaders(request.headers) });
      if (!sess?.user) {
        reply.code(401);
        return errorBody("auth.invalid_refresh_token", {}, lang);
      }
      const user = await getUserRow(Number(sess.user.id));
      if (!user) {
        reply.code(401);
        return errorBody("auth.user_not_found", {}, lang);
      }
      return { user: profilePayload(user) };
    },
  );

  fastify.patch(
    "/users/settings",
    {
      schema: {
        body: {
          type: "object",
          properties: {
            language: { type: "string", enum: ["ru", "en"] },
            base_currency: { type: "string", pattern: "^[A-Z]{3}$" },
            coingecko_api_key: { type: ["string", "null"], maxLength: 255 },
            shoutrrr_url: { type: ["string", "null"], maxLength: 2048 },
            avatar: { type: ["string", "null"], maxLength: 700000 },
          },
        },
      },
    },
    async (
      request: FastifyRequest<{
        Body: {
          language?: string;
          base_currency?: string;
          coingecko_api_key?: string | null;
          shoutrrr_url?: string | null;
          avatar?: string | null;
        };
      }>,
      reply: FastifyReply,
    ) => {
      const userId = request.user?.userId as number;
      const lang = await getUserLang(userId);
      try {
        const { language, base_currency, coingecko_api_key, shoutrrr_url, avatar } = request.body;
        const patch: Partial<UserRow> = {};
        if (language !== undefined) patch.language = language;
        if (base_currency !== undefined) patch.baseCurrency = base_currency;
        // The avatar is a raster-image data URL (or null to remove). SVG is
        // rejected on purpose: stored SVG can execute script in some contexts.
        if (avatar !== undefined) {
          const valid =
            avatar === null ||
            (/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(avatar) &&
              avatar.length <= 700000);
          if (!valid) {
            reply.code(400);
            return errorBody("errors.avatar_invalid", {}, lang);
          }
          patch.avatar = avatar;
        }
        // Masked previews sent back by the client mean "keep the stored value"
        if (coingecko_api_key !== undefined && !isMaskedSecret(coingecko_api_key)) {
          patch.coingeckoApiKey = encrypt((coingecko_api_key || "").trim() || null);
        }
        if (shoutrrr_url !== undefined && !isMaskedSecret(shoutrrr_url)) {
          patch.shoutrrrUrl = encrypt((shoutrrr_url || "").trim() || null);
        }
        if (Object.keys(patch).length === 0) {
          return { success: false, ...errorBody("errors.no_fields_to_update", {}, lang) };
        }
        await db.update(schema.users).set(patch).where(eq(schema.users.id, userId));
        return { success: true };
      } catch (err) {
        fastify.log.warn(err, "Failed to update user settings");
        if (err instanceof Error && err.message?.includes("ENCRYPTION_KEY")) {
          reply.code(400);
          return errorBody("errors.encryption_key_missing", {}, lang);
        }
        reply.code(500);
        return errorBody("errors.failed_to_save_settings", {}, lang);
      }
    },
  );

  fastify.get("/users/me", async (request: FastifyRequest, reply: FastifyReply) => {
    const userId = request.user?.userId as number;
    const user = await getUserRow(userId);
    if (!user) {
      reply.code(404);
      return errorBody("auth.user_not_found", {}, await getUserLang(userId));
    }
    return profilePayload(user);
  });

  fastify.patch(
    "/users/language",
    {
      schema: {
        body: {
          type: "object",
          required: ["language"],
          properties: {
            language: { type: "string", enum: ["ru", "en"] },
          },
        },
      },
    },
    async (request: FastifyRequest<{ Body: { language: string } }>) => {
      await db
        .update(schema.users)
        .set({ language: request.body.language })
        .where(eq(schema.users.id, request.user?.userId as number));
      return { success: true };
    },
  );

  fastify.post(
    "/users/change-password",
    {
      config: { rateLimit: CREDENTIAL_RATE_LIMIT },
      schema: {
        body: {
          type: "object",
          required: ["current_password", "new_password"],
          properties: {
            current_password: { type: "string", maxLength: 128 },
            new_password: { type: "string", minLength: 8, maxLength: 128 },
          },
        },
      },
    },
    async (
      request: FastifyRequest<{
        Body: { current_password: string; new_password: string };
      }>,
      reply: FastifyReply,
    ) => {
      const userId = request.user?.userId as number;
      const { current_password, new_password } = request.body;
      const lang = await getUserLang(userId);
      if (passwordTooLong(new_password)) {
        reply.code(400);
        return errorBody("auth.password_too_long", {}, lang);
      }
      try {
        // Keeps the current session (rotated: forward the fresh cookie),
        // revokes every other one.
        const changed = await auth.api.changePassword({
          body: {
            currentPassword: current_password,
            newPassword: new_password,
            revokeOtherSessions: true,
          },
          headers: toWebHeaders(request.headers),
          returnHeaders: true,
        });
        forwardCookies(reply, changed.headers);
      } catch (err) {
        if (!isApiStatus(err, 401) && !isApiStatus(err, 400) && !isApiStatus(err, 403)) throw err;
        fastify.log.warn({ userId, ip: request.ip, reason: "invalid_current_password" }, "Password change failed");
        reply.code(401);
        return errorBody("auth.invalid_current_password", {}, lang);
      }
      fastify.log.info({ userId, ip: request.ip }, "Password changed");
      return { success: true };
    },
  );

  fastify.get("/users/me/avatar", async (request: FastifyRequest, reply: FastifyReply) => {
    const userId = request.user?.userId as number;
    const user = await getUserRow(userId);
    const avatar = user?.avatar;
    const match = avatar ? avatar.match(/^data:(image\/[a-z+]+);base64,([A-Za-z0-9+/=]+)$/) : null;
    if (!match) {
      reply.code(404);
      return errorBody("errors.avatar_not_found", {}, await getUserLang(userId));
    }
    const etag = crypto.createHash("md5").update(avatar as string).digest("hex");
    reply.header("ETag", `"${etag}"`);
    // no-cache = always revalidate with the ETag: an avatar change is picked
    // up immediately, unchanged avatars answer with a cheap 304
    reply.header("Cache-Control", "private, no-cache");
    reply.header("Content-Type", match[1]);
    return Buffer.from(match[2] as string, "base64");
  });

  fastify.get("/users/sessions", async (request: FastifyRequest) => {
    const headers = toWebHeaders(request.headers);
    const [list, current] = await Promise.all([
      auth.api.listSessions({ headers }),
      auth.api.getSession({ headers }),
    ]);
    const currentToken = current?.session?.token;
    return {
      sessions: (list ?? []).map((s) => ({
        id: s.token,
        created_at: dateText(s.createdAt),
        expires_at: dateText(s.expiresAt),
        is_current: currentToken ? currentToken === s.token : false,
      })),
    };
  });

  fastify.delete(
    "/users/sessions/:id",
    {
      schema: {
        params: {
          type: "object",
          required: ["id"],
          properties: {
            id: { type: "string", minLength: 1 },
          },
        },
      },
    },
    async (
      request: FastifyRequest<{ Params: { id: string } }>,
      reply: FastifyReply,
    ) => {
      const userId = request.user?.userId as number;
      const headers = toWebHeaders(request.headers);
      const lang = await getUserLang(userId);
      const [list, current] = await Promise.all([
        auth.api.listSessions({ headers }),
        auth.api.getSession({ headers }),
      ]);
      const target = (list ?? []).find((s) => s.token === request.params.id);
      if (!target) {
        reply.code(404);
        return errorBody("auth.session_not_found", {}, lang);
      }
      if (current?.session?.token === target.token) {
        reply.code(400);
        return errorBody("auth.cannot_terminate_current", {}, lang);
      }
      await auth.api.revokeSession({ body: { token: target.token }, headers });
      return { success: true };
    },
  );

  fastify.post("/users/logout-all", async (request: FastifyRequest) => {
    const userId = request.user?.userId as number;
    const headers = toWebHeaders(request.headers);
    const current = await auth.api.getSession({ headers });
    if (current?.session?.token) {
      await db
        .delete(schema.session)
        .where(
          and(
            eq(schema.session.userId, userId),
            ne(schema.session.token, current.session.token),
          ),
        );
    } else {
      await db.delete(schema.session).where(eq(schema.session.userId, userId));
    }
    return { success: true };
  });

  fastify.post(
    "/users/test-coingecko-key",
    {
      schema: {
        body: {
          type: "object",
          properties: {
            coingecko_api_key: { type: "string", maxLength: 255 },
          },
        },
      },
    },
    async (
      request: FastifyRequest<{ Body: { coingecko_api_key?: string } }>,
      reply: FastifyReply,
    ) => {
      const userId = request.user?.userId as number;
      const lang = await getUserLang(userId);
      let { coingecko_api_key } = request.body || {};
      // The UI shows a masked preview of the stored key; when the mask (or
      // nothing) comes back, test the STORED secret instead of the literal input.
      if (!coingecko_api_key || isMaskedSecret(coingecko_api_key)) {
        const user = await getUserRow(userId);
        coingecko_api_key = decrypt(user?.coingeckoApiKey) ?? undefined;
        if (!coingecko_api_key) {
          reply.code(400);
          return { valid: false, ...errorBody("errors.no_api_key_configured", {}, lang) };
        }
      }
      try {
        // The key travels in a header, not in the URL (URLs end up in proxy logs)
        const res = await fetch(
          "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd",
          {
            method: "GET",
            headers: { "x-cg-demo-api-key": coingecko_api_key },
            signal: AbortSignal.timeout(10000),
          },
        );
        if (res.ok) {
          return { valid: true };
        }
        if (res.status === 401 || res.status === 403) {
          reply.code(401);
          return { valid: false, ...errorBody("errors.invalid_api_key", {}, lang) };
        }
        reply.code(502);
        return { valid: false, ...errorBody("errors.coingecko_error", {}, lang) };
      } catch (err) {
        fastify.log.warn(err, "CoinGecko key test failed");
        reply.code(502);
        return { valid: false, ...errorBody("errors.coingecko_unreachable", {}, lang) };
      }
    },
  );

  // Public on purpose: logout must work with an expired (or missing) session
  // cookie, otherwise the server-side session row survives.
  fastify.post(
    "/users/logout",
    { config: { public: true } },
    async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        const out = await auth.api.signOut({
          headers: toWebHeaders(request.headers),
          returnHeaders: true,
        });
        forwardCookies(reply, out.headers);
      } catch {
        // An expired or invalid session signs out locally just the same.
      }
      return { success: true };
    },
  );

  // ---------- Two-factor authentication (TOTP, via better-auth) ----------

  fastify.post(
    "/users/2fa/setup",
    {
      config: { rateLimit: CREDENTIAL_RATE_LIMIT },
      schema: {
        body: {
          type: "object",
          required: ["password"],
          properties: {
            password: { type: "string", maxLength: 128 },
          },
        },
      },
    },
    async (
      request: FastifyRequest<{ Body: { password: string } }>,
      reply: FastifyReply,
    ) => {
      const userId = request.user?.userId as number;
      const lang = await getUserLang(userId);
      const user = await getUserRow(userId);
      if (user?.twoFactorEnabled) {
        reply.code(400);
        return errorBody("errors.totp_already_enabled", {}, lang);
      }
      let enabled: { totpURI?: string; backupCodes?: string[] };
      try {
        const result = (await auth.api.enableTwoFactor({
          body: { password: request.body.password },
          headers: toWebHeaders(request.headers),
          returnHeaders: true,
        })) as unknown as { response: typeof enabled; headers: Headers };
        enabled = result.response;
        forwardCookies(reply, result.headers);
      } catch (err) {
        if (!isApiStatus(err, 401) && !isApiStatus(err, 400) && !isApiStatus(err, 403)) throw err;
        reply.code(401);
        return errorBody("auth.invalid_current_password", {}, lang);
      }
      const otpauthUrl = enabled.totpURI ?? "";
      const secret = decodeURIComponent(otpauthUrl.match(/secret=([^&]+)/)?.[1] ?? "");
      const qr = await QRCode.toDataURL(otpauthUrl);
      return { secret, otpauth_url: otpauthUrl, qr };
    },
  );

  fastify.post(
    "/users/2fa/enable",
    {
      config: { rateLimit: CREDENTIAL_RATE_LIMIT },
      schema: {
        body: {
          type: "object",
          required: ["code"],
          properties: {
            code: { type: "string", minLength: 6, maxLength: 8 },
          },
        },
      },
    },
    async (
      request: FastifyRequest<{ Body: { code: string } }>,
      reply: FastifyReply,
    ) => {
      const userId = request.user?.userId as number;
      const lang = await getUserLang(userId);
      try {
        const verified = await auth.api.verifyTOTP({
          body: { code: request.body.code },
          headers: toWebHeaders(request.headers),
          returnHeaders: true,
        });
        forwardCookies(reply, verified.headers);
      } catch (err) {
        if (!isApiStatus(err, 401) && !isApiStatus(err, 400) && !isApiStatus(err, 403)) throw err;
        reply.code(400);
        return errorBody("auth.invalid_totp_code", {}, lang);
      }
      return { success: true };
    },
  );

  fastify.post(
    "/users/2fa/disable",
    {
      config: { rateLimit: CREDENTIAL_RATE_LIMIT },
      schema: {
        body: {
          type: "object",
          required: ["password"],
          properties: {
            password: { type: "string", maxLength: 128 },
            // Accepted for compatibility with the previous client contract;
            // better-auth's disable checks the password (and its own lockout).
            code: { type: "string", minLength: 6, maxLength: 8 },
          },
        },
      },
    },
    async (
      request: FastifyRequest<{ Body: { password: string; code?: string } }>,
      reply: FastifyReply,
    ) => {
      const userId = request.user?.userId as number;
      const lang = await getUserLang(userId);
      try {
        // The plugin verifies the password itself (and tracks failures);
        // a code in the body is rejected, so it is not forwarded.
        await auth.api.disableTwoFactor({
          body: { password: request.body.password },
          headers: toWebHeaders(request.headers),
        });
      } catch (err) {
        if (!isApiStatus(err, 401) && !isApiStatus(err, 400) && !isApiStatus(err, 403)) throw err;
        reply.code(401);
        return errorBody("auth.invalid_current_password", {}, lang);
      }
      return { success: true };
    },
  );
}

export default authRoutes;
