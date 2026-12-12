/**
 * FinApp — identity resolution for route handlers: who the caller is, from
 * a personal API token or a better-auth session cookie (the former Fastify
 * auth plugin's onRequest hook, as a library for Next route handlers).
 *
 * Role and existence always come from the database on every request, so a
 * demotion or a deleted account takes effect at once.
 */
import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { auth } from "./auth-server.ts";
import { decrypt } from "./crypto.ts";
import { db } from "./db/index.ts";
import { schema } from "./db/schema.ts";
import { env } from "./env.ts";
import { errorBody, getReqLang } from "./i18n-server.ts";

export interface SessionUser {
  userId: number;
  login: string;
  role: string;
  viaApiToken: boolean;
}

type UserRow = typeof schema.users.$inferSelect;

/** Re-exported so handlers keep one auth-session import (see id-param.ts). */
export { parseIdParam } from "./id-param.ts";

// Personal API tokens are 64 hex chars; anything else in a Bearer header is
// not a credential this helper understands.
function looksLikeApiToken(token: string): boolean {
  return /^[0-9a-f]{64}$/.test(token);
}

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

// A personal API token is meant for scripts reading and writing finance data.
// It must not mint or revoke credentials, change who can see the owner's data,
// or reach admin/maintenance endpoints: a leaked token would otherwise be a
// full account takeover. `routeUrl` is the matched route pattern.
export function apiTokenForbidden(method: string, routeUrl: string): boolean {
  const url = String(routeUrl || "");
  if (url.startsWith("/api/v1/users/tokens")) return true;
  if (url.startsWith("/api/v1/invites")) return true;
  if (url.startsWith("/api/v1/invite/")) return true;
  if (url.startsWith("/api/v1/users/2fa/")) return true;
  if (url === "/api/v1/users/change-password" || url === "/api/v1/users/logout-all") return true;
  if (url.startsWith("/api/v1/recurring/feed-tokens")) return true;
  if (url.startsWith("/api/v1/admin/")) return true;
  if (
    (url === "/api/v1/shares" || url.startsWith("/api/v1/shares/")) &&
    method !== "GET" &&
    method !== "HEAD"
  )
    return true;
  return false;
}

/**
 * Decodes percent-encoded cookie values. better-auth's session cookie is
 * signed and URL-encoded on the wire (`%2B`, `%2F`, `%3D`); its server API
 * verifies the signature against the raw value, so an encoded cookie that a
 * browser faithfully sends back would fail intermittently (only when the
 * token happens to contain those characters).
 */
export function normalizeCookieHeader(cookie: string): string {
  return cookie
    .split(";")
    .map((part) => {
      const eqIndex = part.indexOf("=");
      if (eqIndex <= 0) return part.trim();
      const name = part.slice(0, eqIndex).trim();
      const rawValue = part.slice(eqIndex + 1).trim();
      try {
        return `${name}=${decodeURIComponent(rawValue)}`;
      } catch {
        return `${name}=${rawValue}`;
      }
    })
    .join("; ");
}

/** The request's headers as a web Headers with decoded cookies (for better-auth). */
export function toWebHeaders(request: NextRequest): Headers {
  const out = new Headers();
  request.headers.forEach((value, name) => {
    out.set(name, name === "cookie" ? normalizeCookieHeader(value) : value);
  });
  return out;
}

const identityColumns = {
  id: schema.users.id,
  username: schema.users.username,
  displayUsername: schema.users.displayUsername,
  role: schema.users.role,
  language: schema.users.language,
};

type IdentityRow = Pick<UserRow, "id" | "username" | "displayUsername" | "role" | "language">;

export type ResolveResult = { user: SessionUser } | { user: null; response: NextResponse };

/**
 * Resolves the caller of an API route. On failure returns the ready-made
 * error response (401, or 403 for a misused API token) to return as-is.
 * A database failure throws, so it surfaces as a 500, not a 401.
 */
export async function resolveUser(request: NextRequest): Promise<ResolveResult> {
  const lang = getReqLang(request.headers);
  const authHeader = request.headers.get("authorization");
  const bearer = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;

  const invalidToken = () =>
    NextResponse.json(errorBody("errors.invalid_token", {}, lang), { status: 401 });

  let user: IdentityRow | undefined;
  let viaApiToken = false;
  let presentedCredential = bearer !== null;

  if (bearer && looksLikeApiToken(bearer)) {
    const tokenHash = hashToken(bearer);
    const rows = await db
      .select(identityColumns)
      .from(schema.apiTokens)
      .innerJoin(schema.users, eq(schema.apiTokens.userId, schema.users.id))
      .where(eq(schema.apiTokens.tokenHash, tokenHash))
      .limit(1);
    if (rows.length === 0) return { user: null, response: invalidToken() };
    void db
      .update(schema.apiTokens)
      .set({ lastUsedAt: new Date().toISOString() })
      .where(eq(schema.apiTokens.tokenHash, tokenHash))
      .then(
        () => {},
        () => {},
      );
    user = rows[0];
    viaApiToken = true;
  } else {
    const webHeaders = toWebHeaders(request);
    if (webHeaders.get("cookie")?.includes("session_token")) presentedCredential = true;
    const sess = await auth.api.getSession({ headers: webHeaders });
    if (sess?.user) {
      const rows = await db
        .select(identityColumns)
        .from(schema.users)
        .where(eq(schema.users.id, Number(sess.user.id)))
        .limit(1);
      if (rows.length === 0) return { user: null, response: invalidToken() };
      user = rows[0];
    }
  }

  if (!user) {
    return {
      user: null,
      response: NextResponse.json(
        errorBody(presentedCredential ? "errors.invalid_token" : "errors.unauthorized", {}, lang),
        { status: 401 },
      ),
    };
  }

  const sessionUser: SessionUser = {
    userId: user.id,
    login: user.displayUsername ?? user.username ?? "",
    role: user.role === "admin" ? "admin" : "user",
    viaApiToken,
  };

  if (viaApiToken && apiTokenForbidden(request.method, new URL(request.url).pathname)) {
    return {
      user: null,
      response: NextResponse.json(
        errorBody("errors.api_token_forbidden", {}, user.language || env.DEFAULT_LANG || "en"),
        { status: 403 },
      ),
    };
  }

  return { user: sessionUser };
}

/** The full users row, or undefined when the account is gone. */
export async function getUserRow(userId: number): Promise<UserRow | undefined> {
  const rows = await db.select().from(schema.users).where(eq(schema.users.id, userId)).limit(1);
  return rows[0];
}

export async function getUserLang(userId: number): Promise<string> {
  const row = await getUserRow(userId);
  return row?.language || env.DEFAULT_LANG || "en";
}

// Secrets (shoutrrr urls embed tokens, coingecko keys are paid) are never
// returned to the client in full — only a masked preview plus a *_set flag.
const MASK = "••••";

export function maskSecret(value: string | null | undefined): string | null {
  if (!value) return null;
  const str = String(value);
  return str.length <= 4 ? MASK : MASK + str.slice(-4);
}

export function isMaskedSecret(value: unknown): boolean {
  return typeof value === "string" && value.startsWith(MASK);
}

/** The profile payload the web app's session state is built from. */
export function profilePayload(user: UserRow) {
  return {
    id: user.id,
    login: user.displayUsername ?? user.username,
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

export function getSetCookies(headers: Headers): string[] {
  const h = headers as unknown as { getSetCookie?: () => string[] };
  return typeof h.getSetCookie === "function" ? h.getSetCookie() : [];
}

/** Copies every Set-Cookie from a better-auth response onto ours. */
export function forwardCookies(response: NextResponse, headers: Headers): void {
  for (const cookie of getSetCookies(headers)) {
    response.headers.append("set-cookie", cookie);
  }
}

/** Request cookies overridden by the pairs a better-auth response just set. */
export function mergeCookieHeader(request: NextRequest, fresh: Headers): string {
  const pairs = new Map<string, string>();
  const apply = (raw: string) => {
    const eqIndex = raw.indexOf("=");
    if (eqIndex > 0) pairs.set(raw.slice(0, eqIndex).trim(), raw.slice(eqIndex + 1).trim());
  };
  for (const part of (request.headers.get("cookie") ?? "").split(";")) apply(part);
  for (const setCookie of getSetCookies(fresh)) apply(setCookie.split(";")[0] ?? "");
  return normalizeCookieHeader(
    [...pairs.entries()].map(([name, value]) => `${name}=${value}`).join("; "),
  );
}

export function isApiStatus(err: unknown, status: number): boolean {
  if (typeof err !== "object" || err === null) return false;
  const e = err as { status?: unknown; statusCode?: unknown };
  return e.status === status || e.statusCode === status;
}

/** A timestamp in the storage format every dialect writes for string-mode columns. */
export function storageNow(offsetMs = 0): string {
  return new Date(Date.now() + offsetMs).toISOString().slice(0, 19).replace("T", " ");
}

/** Whether a driver error is a unique-constraint violation on any dialect. */
export function isDuplicateError(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  // Walk the cause chain (the HomeHub pattern): Drizzle wraps the driver error,
  // and each dialect names the violation differently — PG 23505, MySQL
  // ER_DUP_ENTRY/1062, SQLite SQLITE_CONSTRAINT_UNIQUE/PRIMARYKEY.
  let current: unknown = err;
  for (let depth = 0; depth < 5 && typeof current === "object" && current !== null; depth++) {
    const e = current as { code?: unknown; errno?: unknown };
    const code = String(e.code ?? "");
    if (
      code === "23505" ||
      code === "ER_DUP_ENTRY" ||
      code === "SQLITE_CONSTRAINT_UNIQUE" ||
      code === "SQLITE_CONSTRAINT_PRIMARYKEY" ||
      e.errno === 1062
    ) {
      return true;
    }
    current = (current as { cause?: unknown }).cause;
  }
  const message = err instanceof Error ? err.message : String(err);
  const causeMessage = (err as { cause?: { message?: unknown } }).cause?.message;
  return /unique constraint|duplicate entry/i.test(String(causeMessage ?? message));
}

/**
 * Converts camelCase row keys to the snake_case the API has always spoken
 * (the web types mirror the old PostgreSQL column names). Applied at every
 * response boundary that returns table rows.
 */
export function toSnakeKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(toSnakeKeys);
  if (
    value !== null &&
    typeof value === "object" &&
    !(value instanceof Date) &&
    !Buffer.isBuffer(value)
  ) {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      out[key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase()] = toSnakeKeys(entry);
    }
    return out;
  }
  return value;
}

/** A JSON error response in the uniform envelope. */
export function jsonError(
  key: string,
  lang: string,
  status: number,
  extra: Record<string, unknown> = {},
): NextResponse {
  return NextResponse.json({ ...errorBody(key, {}, lang), ...extra }, { status });
}
