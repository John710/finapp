import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";

/**
 * FinApp — the public liveness probe (the suite contract: `GET /api/health`
 * answers `{status:"ok"}`; a database that does not answer flips it to a
 * 503). It reports only whether the database answers.
 */
export async function GET() {
  try {
    await db.select({ one: sql`1` }).from(schema.currencies).limit(1);
    return NextResponse.json({ status: "ok" });
  } catch {
    return NextResponse.json({ status: "error" }, { status: 503 });
  }
}
