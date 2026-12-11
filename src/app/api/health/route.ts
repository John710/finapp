import { NextResponse } from "next/server";
import { checkHealth } from "@/lib/server/health";

/**
 * FinApp — the public liveness probe (the suite contract: `GET /api/health`
 * answers `{status:"ok"}`; a database that does not answer flips it to a
 * 503). It reports only whether the database answers.
 */
export async function GET() {
  const status = await checkHealth();
  return NextResponse.json({ status }, { status: status === "ok" ? 200 : 503 });
}
