/**
 * FinApp — authentication: better-auth's HTTP handler at /api/auth/* plus the
 * identity resolution every API route relies on (request.user).
 *
 * Identity sources, in order:
 * 1. a personal API token (64 hex chars) — looked up by sha256 in api_tokens;
 * 2. a better-auth session cookie — the normal browser sign-in.
 *
 * Role and existence always come from the database on every request, so a
 * demotion or a deleted account takes effect at once. A database failure is
 * never turned into a 401 (it surfaces as a 500 through the error handler).
 */
import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import fp from "fastify-plugin";
import { db } from "../db/index.ts";
import { schema } from "../db/schema.ts";
import { auth } from "../services/auth.ts";
import { env } from "../services/env.ts";
import { errorBody, getReqLang } from "../services/i18n.js";

declare module "fastify" {
  interface FastifyContextConfig {
    public?: boolean;
    rateLimit?: Record<string, unknown>;
  }
  interface FastifyRequest {
    user?: {
      userId: number;
      login: string;
      role: string;
      viaApiToken: boolean;
    };
  }
}

// Personal API tokens are 64 hex chars; anything else in a Bearer header is
// not a credential this plugin understands.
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
export function apiTokenForbidden(method: string, routeUrl: string | undefined): boolean {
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
      const eq = part.indexOf("=");
      if (eq <= 0) return part.trim();
      const name = part.slice(0, eq).trim();
      const rawValue = part.slice(eq + 1).trim();
      try {
        return `${name}=${decodeURIComponent(rawValue)}`;
      } catch {
        return `${name}=${rawValue}`;
      }
    })
    .join("; ");
}

/** Node's incoming headers as a web Headers (for better-auth's server API). */
export function toWebHeaders(headers: FastifyRequest["headers"]): Headers {
  const out = new Headers();
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined) continue;
    const normalized =
      name.toLowerCase() === "cookie" && !Array.isArray(value)
        ? normalizeCookieHeader(value)
        : value;
    if (Array.isArray(normalized)) {
      for (const item of normalized) out.append(name, item);
    } else {
      out.set(name, normalized);
    }
  }
  return out;
}

type IdentityRow = {
  id: number;
  login: string | null;
  username: string | null;
  role: string;
  language: string;
};

const identityColumns = {
  id: schema.users.id,
  login: schema.users.login,
  username: schema.users.username,
  role: schema.users.role,
  language: schema.users.language,
};

async function authPlugin(fastify: FastifyInstance) {
  // better-auth's own HTTP surface (sign-in/up, session, two-factor, ...).
  fastify.all(
    "/api/auth/*",
    { config: { public: true } },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const url = new URL(request.raw.url ?? "/", `http://${request.headers.host ?? "localhost"}`);
      const method = request.raw.method ?? "GET";
      const webRequest = new Request(url, {
        method,
        headers: toWebHeaders(request.headers),
        ...(method === "GET" || method === "HEAD"
          ? {}
          : ({ body: request.raw, duplex: "half" } as RequestInit)),
      });
      const response = await auth.handler(webRequest);
      reply.code(response.status);
      const setCookies =
        typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
      if (setCookies.length > 0) {
        reply.header("set-cookie", setCookies);
      }
      for (const [name, value] of response.headers.entries()) {
        const lower = name.toLowerCase();
        if (lower === "set-cookie" || lower === "content-length") continue;
        reply.header(name, value);
      }
      return reply.send(Buffer.from(await response.arrayBuffer()));
    },
  );

  fastify.addHook("onRequest", async function authHook(request: FastifyRequest, reply: FastifyReply) {
    // Public routes (login, register, setup-required, health) skip auth.
    if (request.routeOptions?.config?.public) {
      return;
    }

    const path = request.raw.url || request.url;
    if (!path?.startsWith("/api/")) {
      return;
    }

    const authHeader = request.headers.authorization;
    const bearer = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;

    let user: IdentityRow | undefined;
    let viaApiToken = false;
    let presentedCredential = bearer !== null;

    if (bearer && looksLikeApiToken(bearer)) {
      // Personal API token: sha256 lookup, only the hash is stored
      const tokenHash = hashToken(bearer);
      const rows = await db
        .select(identityColumns)
        .from(schema.apiTokens)
        .innerJoin(schema.users, eq(schema.apiTokens.userId, schema.users.id))
        .where(eq(schema.apiTokens.tokenHash, tokenHash))
        .limit(1);
      if (rows.length === 0) {
        return reply.code(401).send(errorBody("errors.invalid_token", {}, getReqLang(request)));
      }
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
      // better-auth session cookie. A database failure here must surface as
      // a 500, not a 401 (a 401 would make the client drop a valid session):
      // only a clean "no session" answer falls through to the 401 below.
      const webHeaders = toWebHeaders(request.headers);
      if (webHeaders.get("cookie")?.includes("session_token")) presentedCredential = true;
      const sess = await auth.api.getSession({ headers: webHeaders });
      if (sess?.user) {
        const userId = Number(sess.user.id);
        const rows = await db
          .select(identityColumns)
          .from(schema.users)
          .where(eq(schema.users.id, userId))
          .limit(1);
        if (rows.length === 0) {
          return reply.code(401).send(errorBody("errors.invalid_token", {}, getReqLang(request)));
        }
        user = rows[0];
      }
    }

    if (!user) {
      return reply
        .code(401)
        .send(
          errorBody(
            presentedCredential ? "errors.invalid_token" : "errors.unauthorized",
            {},
            getReqLang(request),
          ),
        );
    }

    // Every user is a peer with their own data; sharing is resolved per
    // entity via the entity_shares table (services/visibility.js).
    request.user = {
      userId: user.id,
      login: user.username ?? user.login ?? "",
      role: user.role === "admin" ? "admin" : "user",
      viaApiToken,
    };

    if (viaApiToken && apiTokenForbidden(request.method, request.routeOptions?.url)) {
      const lang = user.language || env.DEFAULT_LANG || "en";
      return reply.code(403).send(errorBody("errors.api_token_forbidden", {}, lang));
    }

    const logData = {
      userId: request.user.userId,
      ip: request.ip,
      method: request.method,
      url: request.url,
    };
    if (request.method === "GET") {
      fastify.log.debug(logData, "Authenticated request");
    } else {
      fastify.log.info(logData, "Authenticated request");
    }
  });
}

export default fp(authPlugin, { name: "auth" });
