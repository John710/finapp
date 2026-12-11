import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import pg from "pg";
import { env } from "../services/env.ts";

const { Pool } = pg;

// DATE columns are calendar days, not instants. pg's default parser turns them
// into a Date at local midnight of the Node process (TZ=Asia/Vladivostok in
// production), which JSON then serialises in UTC — 2026-10-29 reached clients
// as "2026-10-28T14:00:00.000Z". Keep them as the 'YYYY-MM-DD' text PostgreSQL
// sends. TIMESTAMP columns are untouched.
pg.types.setTypeParser(pg.types.builtins.DATE, (value: string) => value);

export const POOL_OPTIONS = {
  max: 20,
  connectionTimeoutMillis: 10000,
  // Client-side cap on waiting for a result...
  query_timeout: 30000,
  // ...and a server-side one, so PostgreSQL itself cancels a runaway statement
  // instead of leaving it running after the client gave up.
  statement_timeout: 30000,
  idleTimeoutMillis: 30000,
};

// Transitional (Stage B of the suite unification): unconverted routes still
// query through the pg Pool decorated as `db`; converted modules import the
// Drizzle `db` from ../db/index.ts directly. When the last SQL route is
// converted, the Pool and this decoration go away together.
declare module "fastify" {
  interface FastifyInstance {
    db: pg.Pool;
  }
}

async function dbPlugin(fastify: FastifyInstance) {
  const enableSsl = env.DATABASE_SSL;
  const ssl = enableSsl
    ? { rejectUnauthorized: env.DATABASE_SSL_REJECT_UNAUTHORIZED !== "false" }
    : false;

  const pool = new Pool({
    connectionString: env.DATABASE_URL,
    ssl,
    ...POOL_OPTIONS,
  });

  // An idle client that loses its connection (database restart, network drop)
  // emits 'error' on the pool; without a listener that is an uncaught error
  // and takes the whole process down. The pool discards the client itself.
  pool.on("error", (err: Error) => {
    fastify.log.error({ err }, "PostgreSQL idle client error");
  });

  fastify.decorate("db", pool);

  fastify.addHook("onClose", async () => {
    await pool.end();
  });
}

export default fp(dbPlugin, { name: "db" });
