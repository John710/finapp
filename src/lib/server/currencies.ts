/**
 * FinApp — exchange rates: the fiat list, live CoinGecko crypto prices and
 * the daily/manual refresh that appends rate rows. Ported from the former
 * currencies route; provider URLs, retry shape and fallbacks are unchanged.
 */
import { and, eq } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { schema } from "../../db/schema.ts";
import { storageNow } from "../auth-session.ts";
import { decrypt } from "../crypto.ts";
import { env } from "../env.ts";
import { FALLBACK_CRYPTO_LIST } from "./crypto-fallback.ts";
import fiatCurrencies from "./fiatCurrencies.json" with { type: "json" };
import { guardedFetch } from "./http-fetch.ts";

export interface CryptoCoin {
  id: string;
  symbol: string;
  name: string;
  image: string | null;
  current_price: number | null;
}

export const FALLBACK_SYMBOLS = FALLBACK_CRYPTO_LIST.map((c) => c.symbol.toLowerCase()).join(",");

const FAWAZAHMED0_URL =
  "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json";

// Fast lookup for valid fiat codes from the hardcoded list
const FIAT_CODES = new Set(fiatCurrencies.map((c: { code: string }) => c.code));

function buildHeaders(apiKey: string | undefined): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    "User-Agent": "FinApp/1.0",
  };
  if (apiKey) {
    headers["x-cg-demo-api-key"] = apiKey;
  }
  return headers;
}

function isCoinGeckoError(data: unknown): boolean {
  return (
    (typeof data === "object" &&
      data !== null &&
      ((data as Record<string, unknown>).status as Record<string, unknown> | undefined)
        ?.error_code !== undefined) ||
    (typeof data === "object" && data !== null && "error" in (data as Record<string, unknown>))
  );
}

type FetchResult =
  | { ok: true; data: unknown; status: number }
  | { ok: false; error: string | null };

async function coingeckoFetch(
  path: string,
  apiKey: string | undefined,
  opts: { maxAttempts?: number; baseDelay?: number } = {},
): Promise<FetchResult> {
  const base = "https://api.coingecko.com/api/v3";
  const cleanPath = path.replace(/^\/+/, "");
  const url = new URL(cleanPath, base + "/").toString();
  const maxAttempts = opts.maxAttempts || 3;
  const baseDelay = opts.baseDelay || 5000;
  let lastErr: string | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await guardedFetch(url, {
        headers: buildHeaders(apiKey),
        signal: AbortSignal.timeout(15000),
      });
      const data: unknown = await res.json().catch(() => null);

      if (isCoinGeckoError(data)) {
        lastErr = `CoinGecko error body=${JSON.stringify(data).slice(0, 500)}`;
        console.warn(`CoinGecko attempt ${attempt}/${maxAttempts} API error: ${lastErr}`);
      } else if (!res.ok) {
        lastErr = `HTTP ${res.status} ${res.statusText} body=${JSON.stringify(data).slice(0, 500)}`;
        console.warn(`CoinGecko attempt ${attempt}/${maxAttempts} HTTP error: ${lastErr}`);
      } else if (!Array.isArray(data) && typeof data !== "object") {
        lastErr = `Unexpected response type: ${typeof data}`;
        console.warn(`CoinGecko attempt ${attempt}/${maxAttempts} ${lastErr}`);
      } else {
        return { ok: true, data, status: res.status };
      }

      const retryAfter = res.headers.get("retry-after");
      const delayMs = retryAfter ? Number.parseInt(retryAfter, 10) * 1000 : baseDelay * attempt;

      if (attempt < maxAttempts) {
        console.info(`Waiting ${delayMs}ms before retry...`);
        await new Promise((r) => setTimeout(r, delayMs));
      }
    } catch (fetchErr) {
      lastErr = fetchErr instanceof Error ? fetchErr.message : String(fetchErr);
      console.warn(`CoinGecko attempt ${attempt}/${maxAttempts} network error: ${lastErr}`);
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, baseDelay * attempt));
      }
    }
  }

  return { ok: false, error: lastErr };
}

// A manual refresh appends ~160 exchange_rates rows; the providers update
// daily, so one refresh per window is plenty.
export const MANUAL_REFRESH_MIN_INTERVAL_MINUTES = 10;
let manualRefreshInFlight: Promise<unknown> | null = null;
export function manualRefreshBusy(): boolean {
  return manualRefreshInFlight !== null;
}
export function setManualRefreshInFlight(p: Promise<unknown> | null): void {
  manualRefreshInFlight = p;
}

/** The crypto tickers to price for one user, or every user for the daily job. */
export async function cryptoSymbolsToPrice(
  userId: number | null,
  opts: { allUsers?: boolean } = {},
): Promise<string[]> {
  const { allUsers = false } = opts;
  let rows: { currency: string }[] = [];
  if (allUsers) {
    rows = await db
      .selectDistinct({ currency: schema.accounts.currency })
      .from(schema.accounts)
      .where(eq(schema.accounts.type, "crypto"));
  } else if (userId) {
    rows = await db
      .selectDistinct({ currency: schema.accounts.currency })
      .from(schema.accounts)
      .where(and(eq(schema.accounts.type, "crypto"), eq(schema.accounts.userId, userId)));
  } else {
    return [];
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of rows) {
    const cur = String(r.currency).toLowerCase();
    if (cur && !seen.has(cur)) {
      seen.add(cur);
      out.push(cur);
    }
  }
  return out;
}

export async function fetchCryptoList(apiKey: string | undefined): Promise<{
  ok: boolean;
  data: CryptoCoin[] | null;
  error: string | null;
}> {
  const res = await coingeckoFetch(
    "/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=100&page=1",
    apiKey,
    { maxAttempts: 3, baseDelay: 10000 },
  );
  if (!res.ok || !Array.isArray(res.data) || res.data.length === 0) {
    return { ok: false, data: null, error: res.ok ? null : res.error };
  }
  const data = res.data.map((c) => {
    const coin = c as Record<string, unknown>;
    const image = typeof coin.image === "string" ? coin.image : null;
    return {
      id: String(coin.id ?? ""),
      symbol: String(coin.symbol ?? "").toUpperCase(),
      name: String(coin.name ?? ""),
      image: image
        ? image
            .replace("coin-images.coingecko.com", "assets.coingecko.com")
            .replace("/large/", "/small/")
        : null,
      current_price: typeof coin.current_price === "number" ? coin.current_price : null,
    };
  });
  return { ok: true, data, error: null };
}

export async function updateExchangeRates(
  userId: number | null | undefined,
  opts: { allUsers?: boolean } = {},
): Promise<{ success: boolean; updated: number; cryptoUpdated: number; fiatUpdated: number }> {
  const { allUsers = false } = opts;
  // All external HTTP calls happen BEFORE any writes: with retries they can
  // take a minute or more, and holding connections for that long starves
  // the rest of the app.
  const fiatRes = await guardedFetch(FAWAZAHMED0_URL, {
    headers: { Accept: "application/json", "User-Agent": "FinApp/1.0" },
    signal: AbortSignal.timeout(15000),
  });
  if (!fiatRes.ok) {
    throw new Error(`Fawazahmed0 HTTP ${fiatRes.status}`);
  }
  const fiatData = (await fiatRes.json()) as { usd?: Record<string, unknown> };
  if (!fiatData || !fiatData.usd || typeof fiatData.usd !== "object") {
    throw new Error("Invalid Fawazahmed0 response");
  }

  let storedKey: string | null | undefined;
  if (userId) {
    const userRows = await db
      .select({ key: schema.users.coingeckoApiKey })
      .from(schema.users)
      .where(eq(schema.users.id, userId))
      .limit(1);
    storedKey = userRows[0]?.key;
  }
  const apiKey = decrypt(storedKey) || env.COINGECKO_API_KEY;

  const accountSymbols = await cryptoSymbolsToPrice(userId ?? null, { allUsers });
  const symbols = accountSymbols.length ? accountSymbols.join(",") : FALLBACK_SYMBOLS;
  console.info(`Updating crypto rates for symbols: ${symbols}`);

  const priceRes = await coingeckoFetch(
    `/simple/price?vs_currencies=usd&symbols=${encodeURIComponent(symbols)}`,
    apiKey,
    { maxAttempts: 3, baseDelay: 10000 },
  );

  let marketsData: Record<string, unknown>[] | null = null;
  const priceData =
    priceRes.ok &&
    priceRes.data &&
    typeof priceRes.data === "object" &&
    !Array.isArray(priceRes.data)
      ? (priceRes.data as Record<string, { usd?: unknown }>)
      : null;
  const missingSymbols =
    priceRes.ok && priceData ? accountSymbols.filter((s) => !priceData[s]) : [];
  if (missingSymbols.length) {
    const marketsRes = await coingeckoFetch(
      `/coins/markets?vs_currency=usd&symbols=${encodeURIComponent(missingSymbols.join(","))}&per_page=250`,
      apiKey,
      { maxAttempts: 2, baseDelay: 10000 },
    );
    if (marketsRes.ok && Array.isArray(marketsRes.data)) {
      marketsData = marketsRes.data as Record<string, unknown>[];
    } else {
      console.warn(
        `CoinGecko /coins/markets fallback failed for missing symbols: ${marketsRes.ok ? "bad shape" : marketsRes.error || "unknown"}`,
      );
    }
  }

  if (!priceRes.ok) {
    console.warn("CoinGecko price update failed: " + (priceRes.error || "unknown"));
  }

  const rows: { fromCurrency: string; toCurrency: string; rate: string; source: string }[] = [];
  let fiatUpdated = 0;
  let cryptoUpdated = 0;

  for (const code of FIAT_CODES) {
    const rate = fiatData.usd[code.toLowerCase()];
    if (typeof rate === "number") {
      rows.push({
        fromCurrency: "USD",
        toCurrency: code,
        rate: String(rate),
        source: "fawazahmed0",
      });
      fiatUpdated++;
    } else {
      console.warn(`Fawazahmed0 missing rate for ${code}`);
    }
  }

  if (priceData) {
    for (const [symbol, prices] of Object.entries(priceData)) {
      if (prices && typeof prices.usd === "number") {
        rows.push({
          fromCurrency: symbol.toUpperCase(),
          toCurrency: "USD",
          rate: String(prices.usd),
          source: "coingecko",
        });
        cryptoUpdated++;
      }
    }
  }

  if (Array.isArray(marketsData)) {
    for (const coin of marketsData) {
      if (typeof coin.current_price === "number") {
        rows.push({
          fromCurrency: String(coin.symbol).toUpperCase(),
          toCurrency: "USD",
          rate: String(coin.current_price),
          source: "coingecko",
        });
        cryptoUpdated++;
      }
    }
  }

  if (rows.length > 0) {
    const CHUNK = 500;
    for (let i = 0; i < rows.length; i += CHUNK) {
      await db
        .insert(schema.exchangeRates)
        .values(rows.slice(i, i + CHUNK).map((r) => ({ ...r, updatedAt: storageNow() })));
    }
  }

  return {
    success: true,
    updated: fiatUpdated + cryptoUpdated,
    cryptoUpdated,
    fiatUpdated,
  };
}
