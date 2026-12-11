import { NextResponse } from "next/server";
import { env } from "@/lib/env";

/** GET /api/v1/config/public — public instance settings safe to expose. */
export async function GET() {
  return NextResponse.json({ defaultLanguage: env.DEFAULT_LANG || "en" });
}
