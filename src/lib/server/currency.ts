/**
 * FinApp — currency conversion helpers.
 * All conversions run through decimal.js: intermediate float chains like
 * amount * rate * usdToTarget accumulate rounding error on numeric(24,12)
 * values. convertAmount() returns a plain number for route/SQL callers;
 * convertAmountDecimal() returns the exact Decimal for aggregation code.
 */
import Decimal from "decimal.js";
import { desc } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { schema } from "../../db/schema.ts";
import fiatCurrencies from "./fiatCurrencies.json" with { type: "json" };

const FIAT_CODES = new Set(fiatCurrencies.map((c: { code: string }) => c.code));

export interface ExchangeRate {
  fromCurrency: string;
  toCurrency: string;
  rate: string;
}

/**
 * A computed total as the JSON number the report/dashboard clients read.
 * Only for the serialisation boundary — never feed the result back into
 * arithmetic. Rounds the exact Decimal once (half-up), so 1.005 stays 1.01
 * instead of the float detour's 1.00. Fiat keeps two decimals as before; any
 * other code (a crypto base currency) keeps 8, the most the frontend renders,
 * so 0.00000001 BTC does not collapse to 0.
 */
export function toDisplayNumber(value: string | number | Decimal, currency: string): number {
  const places = FIAT_CODES.has(currency) ? 2 : 8;
  return new Decimal(value).toDecimalPlaces(places).toNumber();
}

/** The newest rate per pair, whichever dialect stores them. */
export async function loadRates(): Promise<ExchangeRate[]> {
  const rows = await db
    .select({
      fromCurrency: schema.exchangeRates.fromCurrency,
      toCurrency: schema.exchangeRates.toCurrency,
      rate: schema.exchangeRates.rate,
    })
    .from(schema.exchangeRates)
    .orderBy(desc(schema.exchangeRates.updatedAt), desc(schema.exchangeRates.id));
  const seen = new Set<string>();
  const rates: ExchangeRate[] = [];
  for (const row of rows) {
    const key = `${row.fromCurrency}->${row.toCurrency}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rates.push(row);
  }
  return rates;
}

export function convertAmountDecimal(
  amount: string | number | Decimal,
  fromCurrency: string,
  toCurrency: string,
  rates: ExchangeRate[] | null,
): Decimal | null {
  if (fromCurrency === toCurrency) return new Decimal(amount);
  if (!rates || rates.length === 0) return null;

  const value = new Decimal(amount);
  const rateOf = (from: string, to: string): Decimal | null => {
    const r = rates.find((r) => r.fromCurrency === from && r.toCurrency === to);
    return r ? new Decimal(r.rate) : null;
  };

  // Direct rate
  const direct = rateOf(fromCurrency, toCurrency);
  if (direct) {
    return value.times(direct);
  }

  // Via USD. Rates are stored as USD->fiat and crypto->USD, so a USD source
  // has no USD->USD row: its USD leg is the identity (USD -> BTC would
  // otherwise find neither a direct nor an inverse path).
  const fromToUsd = fromCurrency === "USD" ? new Decimal(1) : rateOf(fromCurrency, "USD");

  let usdToTarget: Decimal | null = null;
  if (toCurrency === "USD") {
    usdToTarget = new Decimal(1);
  } else {
    usdToTarget = rateOf("USD", toCurrency);
    if (!usdToTarget) {
      // Check if we have target->USD, then inverse it (for crypto)
      const targetToUsd = rateOf(toCurrency, "USD");
      if (targetToUsd) {
        usdToTarget = new Decimal(1).div(targetToUsd);
      }
    }
  }

  if (fromToUsd && usdToTarget) {
    return value.times(fromToUsd).times(usdToTarget);
  }

  // Inverse via USD (e.g. RUB -> USD -> EUR)
  let usdToFrom = rateOf("USD", fromCurrency);
  if (!usdToFrom && fromToUsd) {
    usdToFrom = new Decimal(1).div(fromToUsd);
  }

  if (usdToFrom && usdToTarget) {
    return value.div(usdToFrom).times(usdToTarget);
  }

  return null;
}

export function convertAmount(
  amount: string | number | Decimal,
  fromCurrency: string,
  toCurrency: string,
  rates: ExchangeRate[] | null,
): number | null {
  const converted = convertAmountDecimal(amount, fromCurrency, toCurrency, rates);
  return converted === null ? null : converted.toNumber();
}
