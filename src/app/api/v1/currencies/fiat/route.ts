import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import fiatCurrencies from "@/lib/server/fiatCurrencies.json";
import { resolveUser } from "@/lib/session";

/** GET /api/v1/currencies/fiat — the hardcoded fiat currency list. */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  return NextResponse.json(fiatCurrencies);
}
