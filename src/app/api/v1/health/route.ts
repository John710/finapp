import { NextResponse } from "next/server";
import { checkHealth } from "@/lib/server/health";

/** GET /api/v1/health — the same public liveness probe as /api/health. */
export async function GET() {
  const status = await checkHealth();
  return NextResponse.json({ status }, { status: status === "ok" ? 200 : 503 });
}
