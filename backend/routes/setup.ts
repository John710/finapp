/**
 * FinApp — the first run: the instance has no account yet, so the person in
 * front of it creates the administrator. Registration is never open
 * afterwards — everybody else joins through an invite link
 * (/api/v1/invite/:code), exactly as in HomeHub and Familee.
 *
 * A tiny in-process lock serialises setup attempts (single-instance app),
 * replacing the old PostgreSQL advisory lock so the route stays
 * dialect-agnostic.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { db } from "../db/index.ts";
import { schema } from "../db/schema.ts";
import { createUserAccount } from "../services/auth.ts";
import { passwordTooLong } from "../services/credentials.js";
import { env } from "../services/env.ts";
import { errorBody } from "../services/i18n.js";

let setupInFlight: Promise<void> | null = null;

async function withSetupLock<T>(fn: () => Promise<T>): Promise<T> {
  while (setupInFlight) {
    try {
      await setupInFlight;
    } catch {
      // The previous attempt failed; this one re-checks from scratch.
    }
  }
  let release: () => void = () => {};
  setupInFlight = new Promise<void>((resolve) => {
    release = resolve;
  });
  try {
    return await fn();
  } finally {
    setupInFlight = null;
    release();
  }
}

async function setupRoutes(fastify: FastifyInstance) {
  fastify.post(
    "/setup",
    {
      config: { public: true, rateLimit: { max: 10, timeWindow: "1 minute" } },
      schema: {
        body: {
          type: "object",
          required: ["login", "password"],
          properties: {
            login: { type: "string", minLength: 3, maxLength: 64 },
            password: { type: "string", minLength: 8, maxLength: 128 },
            language: { type: "string", default: "en" },
          },
        },
      },
    },
    async (
      request: FastifyRequest<{ Body: { login: string; password: string; language?: string } }>,
      reply: FastifyReply,
    ) => {
      const { login, password, language } = request.body;
      const lang = language || env.DEFAULT_LANG || "en";
      if (passwordTooLong(password)) {
        reply.code(400);
        return errorBody("auth.password_too_long", {}, lang);
      }

      return withSetupLock(async () => {
        const existing = await db.select({ id: schema.users.id }).from(schema.users).limit(1);
        if (existing.length > 0) {
          reply.code(409);
          return errorBody("auth.setup_done", {}, lang);
        }
        // The first account is the administrator.
        await createUserAccount({ login, password, language: lang, role: "admin" });
        return { success: true };
      });
    },
  );
}

export default setupRoutes;
