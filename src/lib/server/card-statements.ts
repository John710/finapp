/**
 * FinApp — credit card terms and statement validation: pure parsing, no
 * database, following the debt-schedule pattern. Amounts stay exact decimal
 * strings (never floats); routes answer with the shared invalid-request error
 * when a parser refuses the input.
 */
import Decimal from "decimal.js";
import { isRealDateStr } from "./recurring-schedule.ts";

const D = Decimal.clone({ precision: 40 });
const MAX_AMOUNT = new D("1e12");
const MAX_DECIMALS = 12;

export const CARD_DAY_COUNTS = ["actual365", "actualActual"] as const;
export const CARD_ROUNDINGS = ["half_up", "down", "up"] as const;
export const CARD_PAYMENT_PRIORITIES = [
  "fees_interest_principal",
  "interest_principal_fees",
  "principal_interest_fees",
] as const;
export const CARD_STATEMENT_SOURCES = ["manual", "import"] as const;

export interface CardTermsData {
  creditLimit: string;
  graceDays: number;
  statementDay: number | null;
  paymentDay: number | null;
  minPaymentPercent: string | null;
  minPaymentFloor: string | null;
  purchaseRateBps: number | null;
  cashRateBps: number | null;
  dayCount: string;
  rounding: string;
  paymentPriority: string;
  note: string | null;
}

export interface CardStatementData {
  periodStart: string;
  periodEnd: string;
  openingDebt: string;
  closingDebt: string;
  interestCharged: string;
  feesCharged: string;
  minPayment: string | null;
  graceDueAmount: string | null;
  dueDate: string | null;
  source: string;
  note: string | null;
}

export interface StatementPeriod {
  id?: number;
  periodStart: string;
  periodEnd: string;
}

type ParseResult<T> = { ok: true; data: T } | { ok: false };
const fail = <T>(): ParseResult<T> => ({ ok: false });

/** A plain decimal (string form, or a finite JSON number) parsed exactly. */
function parseDecimal(value: unknown): Decimal | null {
  let amount: Decimal | null = null;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    amount = new D(value);
  } else if (typeof value === "string" && /^-?\d{1,12}(\.\d+)?$/.test(value.trim())) {
    amount = new D(value.trim());
  } else {
    return null;
  }
  if (!amount.isFinite() || amount.decimalPlaces() > MAX_DECIMALS) return null;
  if (amount.abs().gte(MAX_AMOUNT)) return null;
  return amount;
}

/** Non-negative amount as an exact string, or null when invalid or absent. */
function parseNonNegative(value: unknown): string | null {
  const amount = parseDecimal(value);
  if (amount === null || amount.lt(0)) return null;
  return amount.toFixed();
}

/** Signed amount (statement debts may go negative on overpayment). */
function parseSigned(value: unknown): string | null {
  const amount = parseDecimal(value);
  return amount !== null ? amount.toFixed() : null;
}

function parseOptionalMoney(
  value: unknown,
  kind: "nonNegative" | "signed" = "nonNegative",
): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return kind === "signed" ? parseSigned(value) : parseNonNegative(value);
}

function parseOptionalInt(value: unknown, min: number, max: number): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max
    ? value
    : undefined;
}

function parseOptionalDate(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return isRealDateStr(value) ? value : undefined;
}

function parseOptionalNote(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return typeof value === "string" ? value : undefined;
}

function asRecord(body: unknown): Record<string, unknown> | null {
  return body !== null && typeof body === "object" && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : null;
}

/**
 * Parses a full card-terms replacement body (the PUT upsert). Omitted
 * optional fields become null/defaults; credit_limit is required.
 */
export function parseCardTermsBody(body: unknown): ParseResult<CardTermsData> {
  const record = asRecord(body);
  if (!record) return fail();
  const creditLimit = parseNonNegative(record.credit_limit);
  if (creditLimit === null) return fail();

  const graceDays =
    record.grace_days === undefined ? 0 : parseOptionalInt(record.grace_days, 0, 365);
  const statementDay = parseOptionalInt(record.statement_day, 1, 28);
  const paymentDay = parseOptionalInt(record.payment_day, 1, 28);
  const purchaseRateBps = parseOptionalInt(record.purchase_rate_bps, 0, 100000);
  const cashRateBps = parseOptionalInt(record.cash_rate_bps, 0, 100000);
  const minPaymentPercent = parseOptionalMoney(record.min_payment_percent);
  const minPaymentFloor = parseOptionalMoney(record.min_payment_floor);
  const note = parseOptionalNote(record.note);
  // undefined here means "present but invalid"; an absent field also parses
  // to undefined and is fine (it becomes null/default below).
  const invalid = (input: unknown, parsed: unknown) => input !== undefined && parsed === undefined;
  if (
    invalid(record.grace_days, graceDays) ||
    invalid(record.statement_day, statementDay) ||
    invalid(record.payment_day, paymentDay) ||
    invalid(record.purchase_rate_bps, purchaseRateBps) ||
    invalid(record.cash_rate_bps, cashRateBps) ||
    invalid(record.min_payment_percent, minPaymentPercent) ||
    invalid(record.min_payment_floor, minPaymentFloor) ||
    invalid(record.note, note)
  ) {
    return fail();
  }
  if (minPaymentPercent && new D(minPaymentPercent).gt(100)) {
    return fail();
  }

  const dayCount = record.day_count === undefined ? "actual365" : record.day_count;
  const rounding = record.rounding === undefined ? "half_up" : record.rounding;
  const paymentPriority =
    record.payment_priority === undefined ? "fees_interest_principal" : record.payment_priority;
  if (!(CARD_DAY_COUNTS as readonly unknown[]).includes(dayCount)) return fail();
  if (!(CARD_ROUNDINGS as readonly unknown[]).includes(rounding)) return fail();
  if (!(CARD_PAYMENT_PRIORITIES as readonly unknown[]).includes(paymentPriority)) return fail();

  return {
    ok: true,
    data: {
      creditLimit,
      graceDays: graceDays ?? 0,
      statementDay: statementDay ?? null,
      paymentDay: paymentDay ?? null,
      minPaymentPercent: minPaymentPercent ?? null,
      minPaymentFloor: minPaymentFloor ?? null,
      purchaseRateBps: purchaseRateBps ?? null,
      cashRateBps: cashRateBps ?? null,
      dayCount: dayCount as string,
      rounding: rounding as string,
      paymentPriority: paymentPriority as string,
      note: note ?? null,
    },
  };
}

/**
 * Parses a card statement body into insertable fields. Period dates are
 * required; money fields default to "0"/null like the columns do. Statement
 * debts are signed (an overpaid card has negative debt), charges are not.
 */
export function parseCardStatementBody(body: unknown): ParseResult<CardStatementData> {
  const record = asRecord(body);
  if (!record) return fail();
  if (!isRealDateStr(record.period_start) || !isRealDateStr(record.period_end)) return fail();
  if ((record.period_end as string) < (record.period_start as string)) return fail();

  const openingDebt = record.opening_debt === undefined ? "0" : parseSigned(record.opening_debt);
  const closingDebt = record.closing_debt === undefined ? "0" : parseSigned(record.closing_debt);
  const interestCharged =
    record.interest_charged === undefined ? "0" : parseNonNegative(record.interest_charged);
  const feesCharged =
    record.fees_charged === undefined ? "0" : parseNonNegative(record.fees_charged);
  const minPayment = parseOptionalMoney(record.min_payment);
  const graceDueAmount = parseOptionalMoney(record.grace_due_amount);
  const dueDate = parseOptionalDate(record.due_date);
  const note = parseOptionalNote(record.note);
  const source = record.source === undefined ? "manual" : record.source;
  const invalid = (input: unknown, parsed: unknown) => input !== undefined && parsed === undefined;
  if (
    openingDebt === null ||
    closingDebt === null ||
    interestCharged === null ||
    feesCharged === null ||
    invalid(record.min_payment, minPayment) ||
    invalid(record.grace_due_amount, graceDueAmount) ||
    invalid(record.due_date, dueDate) ||
    invalid(record.note, note) ||
    !(CARD_STATEMENT_SOURCES as readonly unknown[]).includes(source)
  ) {
    return fail();
  }

  return {
    ok: true,
    data: {
      periodStart: record.period_start,
      periodEnd: record.period_end,
      openingDebt,
      closingDebt,
      interestCharged,
      feesCharged,
      minPayment: minPayment ?? null,
      graceDueAmount: graceDueAmount ?? null,
      dueDate: dueDate ?? null,
      source: source as string,
      note: note ?? null,
    },
  };
}

/** True when two YYYY-MM-DD periods share at least one day (inclusive). */
export function periodsOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string,
): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

/** The first existing statement whose period intersects the candidate. */
export function findStatementOverlap(
  rows: readonly StatementPeriod[],
  candidate: StatementPeriod,
): StatementPeriod | null {
  for (const row of rows) {
    if (candidate.id !== undefined && row.id === candidate.id) continue;
    if (
      periodsOverlap(candidate.periodStart, candidate.periodEnd, row.periodStart, row.periodEnd)
    ) {
      return row;
    }
  }
  return null;
}
