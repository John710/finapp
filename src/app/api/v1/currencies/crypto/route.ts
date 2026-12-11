import { eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { resolveUser } from "@/lib/auth-session";
import { decrypt } from "@/lib/crypto";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { FALLBACK_CRYPTO_LIST } from "@/lib/server/crypto-fallback";
import { type CryptoCoin, fetchCryptoList } from "@/lib/server/currencies";

let cryptoListCache: CryptoCoin[] | null = null;
let cryptoListCacheTime = 0;
const CRYPTO_LIST_CACHE_TTL = 6 * 3600 * 1000; // 6 hours

/** GET /api/v1/currencies/crypto — the CoinGecko coin list (cached, with fallback). */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;

  const now = Date.now();
  if (cryptoListCache && now - cryptoListCacheTime < CRYPTO_LIST_CACHE_TTL) {
    return NextResponse.json(cryptoListCache);
  }

  let apiKey = env.COINGECKO_API_KEY;
  try {
    const rows = await db
      .select({ key: schema.users.coingeckoApiKey })
      .from(schema.users)
      .where(eq(schema.users.id, resolved.user.userId))
      .limit(1);
    apiKey = decrypt(rows[0]?.key) || apiKey;
  } catch (dbErr) {
    console.warn(dbErr, "Failed to fetch user API key");
  }

  const res = await fetchCryptoList(apiKey);
  if (!res.ok || !res.data || res.data.length === 0) {
    console.warn("CoinGecko markets failed, using fallback. Error: " + res.error);
    const response = NextResponse.json(cryptoListCache ?? FALLBACK_CRYPTO_LIST);
    response.headers.set("x-coingecko-rate-limited", "true");
    return response;
  }

  cryptoListCache = res.data;
  cryptoListCacheTime = now;
  return NextResponse.json(cryptoListCache);
}
