import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import type { FastifyReply, FastifyRequest } from "fastify";
import Fastify from "fastify";
import authPlugin from "./plugins/auth.js";
import cronPlugin from "./plugins/cron.js";
import dbPlugin from "./plugins/db.ts";
import shoutrrrPlugin from "./plugins/shoutrrr.ts";
import accountRoutes from "./routes/accounts.js";
import attachmentRoutes from "./routes/attachments.js";
import authRoutes from "./routes/auth.js";
import budgetRoutes from "./routes/budgets.js";
import categoryRoutes from "./routes/categories.js";
import configRoutes from "./routes/config.ts";
import currencyRoutes from "./routes/currencies.js";
import dashboardRoutes from "./routes/dashboard.js";
import debtRoutes from "./routes/debts.js";
import demodataRoutes from "./routes/demodata.js";
import exportRoutes from "./routes/export.js";
import goalRoutes from "./routes/goals.js";
import healthRoutes from "./routes/health.ts";
import importRoutes from "./routes/import.js";
import integrationRoutes from "./routes/integrations.js";
import inviteRoutes from "./routes/invites.js";
import notificationRoutes, { createNotification, sendPushToAll } from "./routes/notifications.js";
import recurringRoutes from "./routes/recurring.js";
import reportRoutes from "./routes/reports.js";
import ruleRoutes from "./routes/rules.js";
import setupRoutes from "./routes/setup.js";
import shareRoutes from "./routes/shares.js";
import tagRoutes from "./routes/tags.js";
import tokenRoutes from "./routes/tokens.js";
import transactionRoutes from "./routes/transactions.js";
import userAdminRoutes from "./routes/users_admin.js";
import versionRoutes from "./routes/version.ts";
import { validateEncryptionKey } from "./services/crypto.js";
import { env } from "./services/env.ts";
import { errorBody, getReqLang, getUserLang } from "./services/i18n.js";
import { notify } from "./services/notify.js";

// Fail fast if encryption key is missing or invalid
validateEncryptionKey();

// The auth plugin (still JS until the better-auth stage) stamps the
// authenticated identity on every API request.
declare module "fastify" {
  interface FastifyRequest {
    user?: {
      userId: number;
      login: string;
      role: string;
      viaApiToken: boolean;
    };
  }
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = env.PORT;
const NODE_ENV = env.NODE_ENV;
const isProduction = NODE_ENV === "production";

const trustedProxies = env.TRUSTED_PROXIES
  ? env.TRUSTED_PROXIES.split(",").map((s) => s.trim())
  : false;

async function start() {
  const app = Fastify({
    logger: {
      level: env.LOG_LEVEL || (isProduction ? "info" : "debug"),
    },
    trustProxy: trustedProxies,
    disableRequestLogging: true,
  });

  // Static files (production build) — register BEFORE rate-limit so assets are not throttled
  const staticPath = path.join(__dirname, "public");
  await app.register(fastifyStatic, {
    root: staticPath,
    prefix: "/",
    wildcard: false,
    // @fastify/static v10 passes the Fastify reply, not the raw ServerResponse
    setHeaders: (reply: FastifyReply, filePath: string) => {
      if (filePath.endsWith("index.html")) {
        reply.header("Cache-Control", "no-cache, no-store, must-revalidate");
        reply.header("Pragma", "no-cache");
        reply.header("Expires", "0");
      }
    },
  });

  // Security
  //
  // The interface is a static export, so every page runs a small inline script (Next's hydration
  // payload). Those scripts are allowed by hash — the list is written by web/scripts/csp-hashes.mjs
  // at build time — so the policy stays free of 'unsafe-inline'.
  let scriptHashes: string[] = [];
  try {
    scriptHashes = JSON.parse(fs.readFileSync(path.join(staticPath, "csp-hashes.json"), "utf8"));
  } catch {
    // A build without the file (an older image) simply keeps 'self'.
  }

  await app.register(helmet, {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", ...scriptHashes],
        scriptSrcAttr: ["'none'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "https:"],
        connectSrc: [
          "'self'",
          "https://api.coingecko.com",
          "https://cdn.jsdelivr.net",
          "https://api.github.com",
        ],
        fontSrc: ["'self'", "https:"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
      },
    },
    // These isolation headers require a secure context (HTTPS/localhost).
    // Disable them so the app works over plain HTTP on a private IP.
    crossOriginOpenerPolicy: false,
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: false,
    originAgentCluster: false,
    // HSTS is intentionally disabled here. For HTTPS deployments it should be
    // configured in the reverse proxy (Traefik/Nginx/Caddy).
    strictTransportSecurity: false,
  });

  // Rate limit
  // NOTE: Fastify 5 removed `req.routerPath` — it silently evaluates to undefined,
  // which used to make allowList() return true for every request (no limiting at all).
  // `req.routeOptions.url` (available in the onRequest hook for matched routes) is the
  // correct property; unmatched routes (404) stay unlimited.
  // These general limits share one counter per client across all API routes.
  // Credential checks (login, register, 2FA) carry their own route-level
  // `config.rateLimit`, which gives them a separate counter: ordinary API traffic
  // cannot use up the login budget, and login attempts do not eat into it either.
  // The plugin's default key generator is kept on purpose: it buckets IPv6
  // clients by their /64 (one subscriber owns a whole /64 and could otherwise
  // rotate through it) and collapses IPv4-mapped addresses to plain IPv4.
  await app.register(rateLimit, {
    max: async (req: FastifyRequest) => {
      if (req.method === "GET") return 240;
      return 90;
    },
    timeWindow: "1 minute",
    ipv6Subnet: 64,
    allowList: (req: FastifyRequest) => {
      if (!req.routeOptions?.url?.startsWith("/api/v1")) return true;
      // Refresh and setup are the session-recovery path: bursts of them happen
      // exactly when sessions break, and rate-limiting those locks the user
      // out. Brute-force protection stays on /auth/login (route-level 10/min).
      const url = req.routeOptions?.url;
      if (url.startsWith("/api/v1/auth/refresh") || url.startsWith("/api/v1/auth/setup-required"))
        return true;
      return false;
    },
  });

  // Cookies
  await app.register(cookie);

  // CORS (conditional)
  const allowedOrigins = env.ALLOWED_ORIGINS;
  if (allowedOrigins) {
    await app.register(cors, {
      origin: allowedOrigins.split(",").map((s) => s.trim()),
      credentials: true,
    });
  }

  // Database
  await app.register(dbPlugin);

  // Auth (JWT decorators)
  await app.register(authPlugin);

  // Decorators used by cron/handlers must be available before they are registered
  app.decorate("notify", async (userId: number, payload: Parameters<typeof notify>[2]) =>
    notify(app, userId, payload),
  );
  app.decorate("sendPushToAll", async (userId: number) => sendPushToAll(app, userId));
  app.decorate("createNotification", async (payload: Parameters<typeof createNotification>[1]) =>
    createNotification(app, payload),
  );

  // Cron (recurring transactions)
  await app.register(cronPlugin);

  // Shoutrrr (external notifications)
  await app.register(shoutrrrPlugin);

  // Multipart uploads
  await app.register(multipart, { limits: { fileSize: 5 * 1024 * 1024 } });

  // API routes
  // /health is also exposed at the root: the Docker/compose healthchecks hit
  // http://localhost:PORT/health, and without this route they only ever saw
  // the SPA fallback (HTTP 200) and never verified the database connection.
  await app.register(healthRoutes);
  await app.register(healthRoutes, { prefix: "/api/v1" });
  await app.register(configRoutes, { prefix: "/api/v1" });
  await app.register(versionRoutes, { prefix: "/api/v1" });
  await app.register(ruleRoutes, { prefix: "/api/v1" });
  await app.register(authRoutes, { prefix: "/api/v1" });
  await app.register(accountRoutes, { prefix: "/api/v1" });
  await app.register(categoryRoutes, { prefix: "/api/v1" });
  await app.register(transactionRoutes, { prefix: "/api/v1" });
  await app.register(budgetRoutes, { prefix: "/api/v1" });
  await app.register(goalRoutes, { prefix: "/api/v1" });
  await app.register(debtRoutes, { prefix: "/api/v1" });
  await app.register(recurringRoutes, { prefix: "/api/v1" });
  await app.register(currencyRoutes, { prefix: "/api/v1" });
  await app.register(reportRoutes, { prefix: "/api/v1" });
  await app.register(exportRoutes, { prefix: "/api/v1" });
  await app.register(tagRoutes, { prefix: "/api/v1" });
  await app.register(importRoutes, { prefix: "/api/v1" });
  await app.register(notificationRoutes, { prefix: "/api/v1" });
  await app.register(demodataRoutes, { prefix: "/api/v1" });
  await app.register(tokenRoutes, { prefix: "/api/v1" });
  await app.register(attachmentRoutes, { prefix: "/api/v1" });
  await app.register(dashboardRoutes, { prefix: "/api/v1" });
  await app.register(shareRoutes, { prefix: "/api/v1" });
  await app.register(userAdminRoutes, { prefix: "/api/v1" });
  await app.register(setupRoutes, { prefix: "/api/v1" });
  await app.register(inviteRoutes, { prefix: "/api/v1" });
  await app.register(integrationRoutes, { prefix: "/api/v1" });

  // Page access logging (skip API, static assets and healthcheck)
  app.addHook("onRequest", async (request: FastifyRequest) => {
    const url = request.url;
    const isStatic = /\.(js|css|png|jpg|jpeg|gif|svg|ico|woff|woff2|ttf|eot|json|map)(\?.*)?$/.test(
      url,
    );
    if (url !== "/health" && !url.startsWith("/api/") && !isStatic) {
      app.log.info({ method: request.method, url, ip: request.ip }, "Page request");
    }
  });

  // SPA fallback and API 404
  app.setNotFoundHandler(async (request: FastifyRequest, reply: FastifyReply) => {
    if (request.url.startsWith("/api/")) {
      return reply.code(404).send(errorBody("errors.not_found", {}, getReqLang(request)));
    }
    return reply.sendFile("index.html", staticPath);
  });

  // Unhandled errors (DB constraint violations, driver failures) must never
  // leak err.message or stack traces to the client. Framework errors that
  // already carry a status code (schema validation, rate limit, body parsing)
  // keep Fastify's standard error body.
  app.setErrorHandler(
    async (
      err: Error & { statusCode?: number; status?: number; code?: string },
      request: FastifyRequest,
      reply: FastifyReply,
    ) => {
      const lang = request.user?.userId
        ? await getUserLang(request.server.db, request.user.userId)
        : getReqLang(request);
      const status = err.statusCode || err.status;
      if (status) {
        return reply.code(status).send({
          statusCode: status,
          error: err.name || "Error",
          message: err.message,
        });
      }
      if (typeof err.code === "string") {
        if (err.code === "23505") {
          request.log.warn({ err }, "Unique constraint violation");
          return reply.code(409).send(errorBody("errors.duplicate", {}, lang));
        }
        if (err.code.startsWith("23")) {
          request.log.warn({ err }, "Constraint violation");
          return reply.code(409).send(errorBody("errors.conflict", {}, lang));
        }
        if (err.code.startsWith("22")) {
          request.log.warn({ err }, "Invalid data rejected by database");
          return reply.code(400).send(errorBody("errors.bad_request", {}, lang));
        }
      }
      request.log.error({ err }, "Unhandled error");
      return reply.code(500).send(errorBody("errors.internal", {}, lang));
    },
  );

  // Graceful shutdown: `docker stop` sends SIGTERM. app.close() stops accepting
  // connections, lets in-flight requests finish and runs the onClose hooks
  // (cron jobs stop, the pg pool ends) before the process exits.
  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    app.log.info({ signal }, "Shutting down");
    // Never hang past the container's stop timeout on a stuck request
    setTimeout(() => {
      app.log.error("Graceful shutdown timed out, exiting");
      process.exit(1);
    }, 10000).unref();
    try {
      await app.close();
      process.exit(0);
    } catch (err) {
      app.log.error(err, "Error during shutdown");
      process.exit(1);
    }
  };
  process.once("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
  process.once("SIGINT", () => {
    void shutdown("SIGINT");
  });

  try {
    await app.listen({ port: PORT, host: "0.0.0.0" });
    app.log.info(`Server listening on http://0.0.0.0:${PORT}`);
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

start();
