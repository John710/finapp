/**
 * FinApp — report aggregations over the visible ledger, computed in JS with
 * exact Decimals (the former SQL GROUP BYs are portable-by-construction now:
 * month buckets come from the YYYY-MM-DD strings themselves).
 */
import Decimal from "decimal.js";
import { and, eq, gte, inArray, isNotNull, isNull, lte } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { schema } from "../../db/schema.ts";
import { convertAmountDecimal, type ExchangeRate, loadRates } from "./currency.ts";
import { type FlowType, flowTypeOf } from "./flows.ts";

export interface FlowRow {
  amount: string;
  date: string;
  month: string;
  type: FlowType;
  accountCurrency: string;
  accountType: string;
  categoryId: number | null;
  categoryName: string | null;
  categoryColor: string | null;
}

export interface FlowFilters {
  from?: string;
  to?: string;
  accountId?: number;
  type?: string;
  /** parentOnly: split children excluded (flow totals). categoryMode: split parents excluded. */
  mode: "parentOnly" | "category";
  /** Only rows booked by a recurring rule (the recurring-plan actual). */
  recurringOnly?: boolean;
  /** Only operations that have been booked to the balance. */
  postedOnly?: boolean;
}

/** Transaction rows over the visible accounts, classified into flow types. */
export async function loadFlowRows(visible: number[], filters: FlowFilters): Promise<FlowRow[]> {
  if (visible.length === 0) return [];
  const conditions = [inArray(schema.transactions.accountId, visible)];
  if (filters.mode === "parentOnly") {
    conditions.push(isNull(schema.transactions.parentId));
  } else {
    conditions.push(eq(schema.transactions.isSplit, false));
  }
  if (filters.from) conditions.push(gte(schema.transactions.date, filters.from));
  if (filters.to) conditions.push(lte(schema.transactions.date, filters.to));
  if (filters.accountId) conditions.push(eq(schema.transactions.accountId, filters.accountId));
  if (filters.type) conditions.push(eq(schema.transactions.type, filters.type));
  if (filters.recurringOnly) conditions.push(isNotNull(schema.transactions.recurringRuleId));
  if (filters.postedOnly) conditions.push(eq(schema.transactions.postingStatus, "posted"));

  const rows = await db
    .select({
      amount: schema.transactions.amount,
      date: schema.transactions.date,
      type: schema.transactions.type,
      transferPairId: schema.transactions.transferPairId,
      transferToAccountId: schema.transactions.transferToAccountId,
      accountCurrency: schema.accounts.currency,
      accountType: schema.accounts.type,
      categoryId: schema.transactions.categoryId,
      categoryName: schema.categories.name,
      categoryColor: schema.categories.color,
    })
    .from(schema.transactions)
    .innerJoin(schema.accounts, eq(schema.accounts.id, schema.transactions.accountId))
    .leftJoin(schema.categories, eq(schema.categories.id, schema.transactions.categoryId))
    .where(and(...conditions));

  return rows.map((r) => ({
    amount: r.amount,
    date: String(r.date),
    month: String(r.date).slice(0, 7),
    type: flowTypeOf(r),
    accountCurrency: r.accountCurrency,
    accountType: r.accountType,
    categoryId: r.categoryId,
    categoryName: r.categoryName,
    categoryColor: r.categoryColor,
  }));
}

/**
 * Convert a grouped amount into the base currency as an exact Decimal.
 * When no rate exists the raw amount is used (and logged) so the report
 * degrades gracefully instead of hiding the money.
 */
export function sumInBase(
  amount: string | number | Decimal,
  accountCurrency: string | null,
  baseCurrency: string,
  rates: ExchangeRate[],
): Decimal {
  if (!accountCurrency || accountCurrency === baseCurrency) {
    return new Decimal(amount);
  }
  const converted = convertAmountDecimal(amount, accountCurrency, baseCurrency, rates);
  if (converted !== null) return converted;
  console.warn(
    `Report conversion failed for ${accountCurrency} -> ${baseCurrency}, using raw amount ${amount}`,
  );
  return new Decimal(amount);
}

export async function loadRatesCached(): Promise<ExchangeRate[]> {
  return loadRates();
}
