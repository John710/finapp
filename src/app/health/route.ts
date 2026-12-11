import { NextResponse } from "next/server";
import { checkHealth } from "@/lib/server/health";

/**
 * FinApp — the public liveness probe at the root (the suite contract from
 * the Fastify days: `GET /health` answers `{status:"ok"}`; a database that
 * does not answer flips it to a 503). Compose healthchecks and external
 * monitors target this path; /api/health and /api/v1/health answer the same.
 */
export async function GET() {
  const status = await checkHealth();
  return NextResponse.json({ status }, { status: status === "ok" ? 200 : 503 });
}
