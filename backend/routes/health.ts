import { sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { db } from "../db/index.ts";
import { schema } from "../db/schema.ts";

/**
 * FinApp — the public liveness probe (the suite contract: `GET /health`
 * answers `{status:"ok"}`; a database that does not answer flips it to a
 * 503). It reports only whether the database answers: the version and uptime
 * were readable by anyone (fingerprinting, restart timing) and no client
 * used them.
 */
async function healthRoutes(fastify: FastifyInstance) {
  fastify.get("/health", { config: { public: true } }, async (request, reply) => {
    try {
      // Any cheap round-trip proves the database is there; the currencies
      // table is just the smallest always-existing one to select from.
      await db.select({ one: sql`1` }).from(schema.currencies).limit(1);
      return { status: "ok" };
    } catch {
      reply.code(503);
      return { status: "error" };
    }
  });
}

export default healthRoutes;
