import { desc } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { resolveUser, toSnakeKeys } from "@/lib/auth-session";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { updateExchangeRates } from "@/lib/server/currencies";

async function latestRates() {
  const rows = await db
    .select()
    .from(schema.exchangeRates)
    .orderBy(desc(schema.exchangeRates.updatedAt), desc(schema.exchangeRates.id));
  const seen = new Set<string>();
  const out: (typeof rows)[number][] = [];
  for (const row of rows) {
    const key = `${row.fromCurrency}->${row.toCurrency}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(row);
  }
  out.sort((a, b) =>
    a.fromCurrency === b.fromCurrency
      ? a.toCurrency.localeCompare(b.toCurrency)
      : a.fromCurrency.localeCompare(b.fromCurrency),
  );
  return out;
}

/** GET /api/v1/currencies — current rates (latest per pair). */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  let rows = await latestRates();
  if (rows.length === 0) {
    console.info("No exchange rates found, triggering auto-update");
    try {
      const updateResult = await updateExchangeRates(resolved.user.userId);
      rows = await latestRates();
      const response = NextResponse.json(toSnakeKeys(rows));
      if (updateResult.cryptoUpdated === 0) {
        response.headers.set("x-coingecko-rate-limited", "true");
      }
      return response;
    } catch (err) {
      console.warn(err, "Auto-update of exchange rates failed");
      const response = NextResponse.json(toSnakeKeys(rows));
      response.headers.set("x-coingecko-rate-limited", "true");
      return response;
    }
  }
  return NextResponse.json(toSnakeKeys(rows));
}
