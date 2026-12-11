import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import {
  getUserLang,
  getUserRow,
  isMaskedSecret,
  jsonError,
  resolveUser,
} from "@/lib/auth-session";
import { decrypt } from "@/lib/crypto";
import { errorBody } from "@/lib/i18n-server";

/** Tests a CoinGecko API key (the stored one when the masked preview comes back). */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const body = (await request.json().catch(() => ({}))) as { coingecko_api_key?: string };
  let apiKey = body.coingecko_api_key;

  // The UI shows a masked preview of the stored key; when the mask (or
  // nothing) comes back, test the STORED secret instead of the literal input.
  if (!apiKey || isMaskedSecret(apiKey)) {
    const user = await getUserRow(userId);
    apiKey = decrypt(user?.coingeckoApiKey) ?? undefined;
    if (!apiKey) {
      return NextResponse.json(
        { valid: false, ...errorBody("errors.no_api_key_configured", {}, lang) },
        { status: 400 },
      );
    }
  }
  try {
    // The key travels in a header, not in the URL (URLs end up in proxy logs)
    const res = await fetch(
      "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd",
      {
        method: "GET",
        headers: { "x-cg-demo-api-key": apiKey },
        signal: AbortSignal.timeout(10000),
      },
    );
    if (res.ok) {
      return NextResponse.json({ valid: true });
    }
    if (res.status === 401 || res.status === 403) {
      return NextResponse.json(
        { valid: false, ...errorBody("errors.invalid_api_key", {}, lang) },
        { status: 401 },
      );
    }
    return NextResponse.json(
      { valid: false, ...errorBody("errors.coingecko_error", {}, lang) },
      { status: 502 },
    );
  } catch {
    return jsonError("errors.coingecko_unreachable", lang, 502);
  }
}
