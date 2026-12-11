import { desc } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, jsonError, resolveUser } from "@/lib/auth-session";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { errorBody } from "@/lib/i18n-server";
import {
  MANUAL_REFRESH_MIN_INTERVAL_MINUTES,
  manualRefreshBusy,
  setManualRefreshInFlight,
  updateExchangeRates,
} from "@/lib/server/currencies";

/**
 * POST /api/v1/currencies/update — throttled instance-wide: every refresh
 * appends a full set of rows, and the sources only move daily. One refresh
 * runs at a time and a new one is refused (429) while the last is younger
 * than the window.
 */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);

  const throttled = () => {
    const response = NextResponse.json(
      errorBody(
        "errors.rates_refresh_throttled",
        { minutes: MANUAL_REFRESH_MIN_INTERVAL_MINUTES },
        lang,
      ),
      { status: 429 },
    );
    response.headers.set("retry-after", String(MANUAL_REFRESH_MIN_INTERVAL_MINUTES * 60));
    return response;
  };

  if (manualRefreshBusy()) return throttled();

  const work = (async () => {
    const rows = await db
      .select({ updatedAt: schema.exchangeRates.updatedAt })
      .from(schema.exchangeRates)
      .orderBy(desc(schema.exchangeRates.updatedAt))
      .limit(1);
    const latest = rows[0]?.updatedAt;
    if (latest) {
      const ageMs = Date.now() - new Date(String(latest).replace(" ", "T")).getTime();
      if (ageMs >= 0 && ageMs < MANUAL_REFRESH_MIN_INTERVAL_MINUTES * 60 * 1000) {
        return { throttled: true as const };
      }
    }
    return { result: await updateExchangeRates(userId) };
  })();
  setManualRefreshInFlight(work);

  let outcome: Awaited<typeof work>;
  try {
    outcome = await work;
  } catch (err) {
    console.warn(err, "Exchange rates update failed");
    const response = jsonError("errors.failed_to_fetch_rates", lang, 502);
    response.headers.set("x-coingecko-rate-limited", "true");
    return response;
  } finally {
    setManualRefreshInFlight(null);
  }

  if ("throttled" in outcome) return throttled();
  const response = NextResponse.json(outcome.result);
  if (outcome.result.cryptoUpdated === 0) {
    response.headers.set("x-coingecko-rate-limited", "true");
  }
  return response;
}
