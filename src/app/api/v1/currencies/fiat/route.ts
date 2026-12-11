import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { resolveUser } from "@/lib/auth-session";
import fiatCurrencies from "@/lib/server/fiatCurrencies.json";

/** GET /api/v1/currencies/fiat — the hardcoded fiat currency list. */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  return NextResponse.json(fiatCurrencies);
}
