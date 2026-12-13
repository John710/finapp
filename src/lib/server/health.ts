/**
 * FinApp — the public liveness probe (the suite contract: `GET /health`
 * answers `{status:"ok"}`; a database that does not answer flips it to a
 * 503). It reports only whether the database answers.
 */
import { sql } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { schema } from "../../db/schema.ts";

export async function checkHealth(): Promise<"ok" | "error"> {
  try {
    // Any cheap round-trip proves the database is there; the currencies
    // table is just the smallest always-existing one to select from.
    await db.select({ one: sql`1` }).from(schema.currencies).limit(1);
    return "ok";
  } catch {
    return "error";
  }
}
