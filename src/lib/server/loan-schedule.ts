/**
 * FinApp — loan terms parsing and repayment schedule calculation: pure math,
 * no database. Interest accrues on actual calendar days (actual/365, or
 * actual/actual splitting at year boundaries) and is rounded once per
 * payment period, by the contract's rounding rule. The contract payment, when
 * given, is authoritative; annuity/differentiated formulas only forecast.
 */
import Decimal from "decimal.js";
import { isRealDateStr, monthDay, monthIndex } from "./recurring-schedule.ts";

const D = Decimal.clone({ precision: 40 });
const MAX_AMOUNT = new D("1e12");

export const LOAN_PAYMENT_TYPES = ["annuity", "differentiated"] as const;
export const LOAN_DAY_COUNTS = ["actual365", "actualActual"] as const;
export const LOAN_ROUNDINGS = ["half_up", "down", "up"] as const;

export type LoanRounding = (typeof LOAN_ROUNDINGS)[number];

export interface LoanTermsData {
  annualRateBps: number;
  termMonths: number;
  paymentType: string;
  startDate: string;
  firstPaymentDate: string;
  contractPayment: string | null;
  dayCount: string;
  rounding: string;
  note: string | null;
}

export interface LoanScheduleRow {
  position: number;
  dueDate: string;
  amount: string;
  principalPart: string;
  interestPart: string;
  balanceAfter: string;
}

export type LoanParseResult<T> = { ok: true; data: T } | { ok: false; error: string };
export type LoanScheduleResult =
  | { ok: true; rows: LoanScheduleRow[] }
  | { ok: false; error: string };

const fail = <T>(error: string): LoanParseResult<T> => ({ ok: false, error });

export function roundingMode(rounding: string): Decimal.Rounding {
  if (rounding === "down") return D.ROUND_DOWN;
  if (rounding === "up") return D.ROUND_UP;
  return D.ROUND_HALF_UP;
}

function parseMoney(value: unknown): string | null {
  let amount: Decimal | null = null;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    amount = new D(value);
  } else if (typeof value === "string" && /^\d{1,12}(\.\d+)?$/.test(value.trim())) {
    amount = new D(value.trim());
  } else {
    return null;
  }
  if (!amount.isFinite() || amount.lt(0) || amount.gte(MAX_AMOUNT)) return null;
  if (amount.decimalPlaces() > 12) return null;
  return amount.toFixed();
}

function parseIntInRange(value: unknown, min: number, max: number): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max
    ? value
    : null;
}

/** Parses a full loan-terms replacement body (the PUT upsert). */
export function parseLoanTermsBody(body: unknown): LoanParseResult<LoanTermsData> {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return fail("errors.invalid_request");
  }
  const record = body as Record<string, unknown>;
  const annualRateBps = parseIntInRange(record.annual_rate_bps, 0, 100000);
  const termMonths = parseIntInRange(record.term_months, 1, 600);
  const contractPayment =
    record.contract_payment === undefined || record.contract_payment === null
      ? null
      : parseMoney(record.contract_payment);
  if (annualRateBps === null || termMonths === null) return fail("errors.invalid_request");
  if (
    record.contract_payment !== undefined &&
    record.contract_payment !== null &&
    contractPayment === null
  ) {
    return fail("errors.invalid_request");
  }
  if (!isRealDateStr(record.start_date) || !isRealDateStr(record.first_payment_date)) {
    return fail("errors.invalid_request");
  }
  if ((record.first_payment_date as string) < (record.start_date as string)) {
    return fail("errors.invalid_request");
  }
  const paymentType = record.payment_type === undefined ? "annuity" : record.payment_type;
  const dayCount = record.day_count === undefined ? "actual365" : record.day_count;
  const rounding = record.rounding === undefined ? "half_up" : record.rounding;
  const note =
    record.note === undefined || record.note === null
      ? null
      : typeof record.note === "string"
        ? record.note
        : undefined;
  if (note === undefined) return fail("errors.invalid_request");
  if (!(LOAN_PAYMENT_TYPES as readonly unknown[]).includes(paymentType)) {
    return fail("errors.invalid_request");
  }
  if (!(LOAN_DAY_COUNTS as readonly unknown[]).includes(dayCount)) {
    return fail("errors.invalid_request");
  }
  if (!(LOAN_ROUNDINGS as readonly unknown[]).includes(rounding)) {
    return fail("errors.invalid_request");
  }
  return {
    ok: true,
    data: {
      annualRateBps,
      termMonths,
      paymentType: paymentType as string,
      startDate: record.start_date,
      firstPaymentDate: record.first_payment_date,
      contractPayment,
      dayCount: dayCount as string,
      rounding: rounding as string,
      note,
    },
  };
}

function daysBetween(from: string, to: string): number {
  const ms = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

function isLeap(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** Unrounded interest for [from, to): principal × bps/10000 × days/yearDays. */
export function interestBetween(
  principal: string | number | Decimal,
  annualRateBps: number,
  from: string,
  to: string,
  dayCount: string,
): Decimal {
  const balance = new D(principal);
  const rate = new D(annualRateBps).div(10000);
  if (balance.lte(0) || rate.lte(0) || to <= from) return new D(0);
  if (dayCount !== "actualActual") {
    return balance.times(rate).times(daysBetween(from, to)).div(365);
  }
  let total = new D(0);
  let cursor = from;
  while (cursor < to) {
    const year = Number(cursor.slice(0, 4));
    const boundary = `${year + 1}-01-01`;
    const segmentEnd = boundary < to ? boundary : to;
    const days = daysBetween(cursor, segmentEnd);
    total = total.plus(
      balance
        .times(rate)
        .times(days)
        .div(isLeap(year) ? 366 : 365),
    );
    cursor = segmentEnd;
  }
  return total;
}

export interface GenerateScheduleParams {
  principal: string | number;
  annualRateBps: number;
  termMonths: number;
  paymentType: string;
  startDate: string;
  firstPaymentDate: string;
  contractPayment?: string | null;
  principalShare?: string | null;
  dayCount?: string;
  rounding?: string;
  digits?: number;
  startPosition?: number;
}

function annuityPayment(
  principal: Decimal,
  annualRateBps: number,
  months: number,
  rounding: string,
  digits: number,
): Decimal {
  const r = new D(annualRateBps).div(10000).div(12);
  if (r.lte(0)) {
    return principal.div(months).toDecimalPlaces(digits, roundingMode(rounding));
  }
  const factor = new D(1).minus(new D(1).plus(r).pow(-months));
  return principal.times(r).div(factor).toDecimalPlaces(digits, roundingMode(rounding));
}

/**
 * Generates a repayment schedule. Annuity payments are equal (contract
 * payment wins when given); differentiated splits principal evenly. The last
 * row absorbs the rounding tail so the balance ends at exactly zero.
 */
export function generateLoanSchedule(params: GenerateScheduleParams): LoanScheduleResult {
  const digits = params.digits ?? 2;
  const rounding = params.rounding ?? "half_up";
  const dayCount = params.dayCount ?? "actual365";
  const mode = roundingMode(rounding);
  const principal = new D(params.principal);
  if (
    !principal.isFinite() ||
    principal.lt(0) ||
    !Number.isInteger(params.termMonths) ||
    params.termMonths < 1 ||
    params.termMonths > 600 ||
    !isRealDateStr(params.startDate) ||
    !isRealDateStr(params.firstPaymentDate) ||
    params.firstPaymentDate < params.startDate
  ) {
    return { ok: false, error: "errors.invalid_request" };
  }
  if (principal.lte(0)) return { ok: true, rows: [] };

  const startPosition = params.startPosition ?? 1;
  const anchorDay = Number(params.firstPaymentDate.slice(8, 10));
  const firstIndex = monthIndex(params.firstPaymentDate);
  const contractPayment = params.contractPayment ? new D(params.contractPayment) : null;
  const annuity =
    params.paymentType !== "differentiated"
      ? (contractPayment ??
        annuityPayment(principal, params.annualRateBps, params.termMonths, rounding, digits))
      : null;
  const principalShare =
    params.paymentType === "differentiated"
      ? params.principalShare
        ? new D(params.principalShare)
        : principal.div(params.termMonths).toDecimalPlaces(digits, mode)
      : null;

  const rows: LoanScheduleRow[] = [];
  let balance = principal;
  let previousDate = params.startDate;
  for (let i = 0; i < params.termMonths && balance.gt(0); i += 1) {
    const dueDate = monthDay(firstIndex + i, anchorDay);
    const interest = interestBetween(
      balance,
      params.annualRateBps,
      previousDate,
      dueDate,
      dayCount,
    ).toDecimalPlaces(digits, mode);
    let principalPart: Decimal;
    let amount: Decimal;
    if (i === params.termMonths - 1 || (annuity !== null && balance.plus(interest).lte(annuity))) {
      principalPart = balance;
      amount = balance.plus(interest);
    } else if (annuity !== null) {
      amount = annuity;
      principalPart = amount.minus(interest);
    } else {
      principalPart = principalShare as Decimal;
      amount = principalPart.plus(interest);
    }
    if (principalPart.lte(0)) return { ok: false, error: "errors.loan_payment_too_low" };
    balance = balance.minus(principalPart);
    rows.push({
      position: startPosition + i,
      dueDate,
      amount: amount.toFixed(),
      principalPart: principalPart.toFixed(),
      interestPart: interest.toFixed(),
      balanceAfter: balance.toFixed(),
    });
    previousDate = dueDate;
  }
  if (balance.gt(0)) return { ok: false, error: "errors.loan_payment_too_low" };
  return { ok: true, rows };
}

export interface EarlyRepaymentParams {
  terms: GenerateScheduleParams & { principal: string | number };
  schedule: LoanScheduleRow[];
  paidThroughPosition: number;
  earlyDate: string;
  extraAmount: string | number;
  mode: "reduce_term" | "reduce_payment";
}

/**
 * Recalculates the remaining schedule after an early repayment made on a
 * scheduled payment date (after that row's payment). Interest accrued since
 * the last paid row is settled first: if the extra amount does not cover it,
 * the repayment is refused rather than silently misallocated.
 */
export function recalculateAfterEarlyRepayment(
  params: EarlyRepaymentParams,
): LoanScheduleResult & { interestPaid?: string; principalPaid?: string } {
  const digits = params.terms.digits ?? 2;
  const rounding = params.terms.rounding ?? "half_up";
  const dayCount = params.terms.dayCount ?? "actual365";
  const mode = roundingMode(rounding);
  const paidRow = params.schedule.find((row) => row.position === params.paidThroughPosition);
  if (!paidRow || !isRealDateStr(params.earlyDate)) {
    return { ok: false, error: "errors.invalid_request" };
  }
  const balance = new D(paidRow.balanceAfter);
  const accrued = interestBetween(
    balance,
    params.terms.annualRateBps,
    paidRow.dueDate,
    params.earlyDate,
    dayCount,
  ).toDecimalPlaces(digits, mode);
  const extra = new D(params.extraAmount);
  if (!extra.isFinite() || extra.lte(0)) return { ok: false, error: "errors.invalid_request" };
  if (extra.lte(accrued)) return { ok: false, error: "errors.early_repayment_too_small" };
  const principalPaid = extra.minus(accrued).toDecimalPlaces(digits, mode);
  const newBalance = balance.minus(principalPaid);
  if (newBalance.lt(0)) return { ok: false, error: "errors.invalid_request" };
  if (newBalance.lte(0))
    return {
      ok: true,
      rows: [],
      interestPaid: accrued.toFixed(),
      principalPaid: balance.toFixed(),
    };

  const lastPosition = params.schedule.reduce((max, row) => Math.max(max, row.position), 0);
  const remainingMonths = Math.max(1, lastPosition - params.paidThroughPosition);
  const nextDue = (() => {
    const idx = monthIndex(paidRow.dueDate) + 1;
    return monthDay(idx, Number(paidRow.dueDate.slice(8, 10)));
  })();
  const isAnnuity = params.terms.paymentType !== "differentiated";
  const keepPayment = params.mode === "reduce_term" && isAnnuity ? new D(paidRow.amount) : null;
  const keepShare = params.mode === "reduce_term" && !isAnnuity ? paidRow.principalPart : null;
  const generated = generateLoanSchedule({
    principal: newBalance.toFixed(),
    annualRateBps: params.terms.annualRateBps,
    termMonths:
      params.mode === "reduce_term" && !isAnnuity
        ? Math.ceil(newBalance.div(new D(paidRow.principalPart)).toNumber())
        : remainingMonths,
    paymentType: params.terms.paymentType,
    startDate: paidRow.dueDate,
    firstPaymentDate: nextDue,
    contractPayment: keepPayment ? keepPayment.toFixed() : (params.terms.contractPayment ?? null),
    principalShare: keepShare,
    dayCount,
    rounding,
    digits,
    startPosition: params.paidThroughPosition + 1,
  });
  if (!generated.ok) return generated;
  return {
    ok: true,
    rows: generated.rows,
    interestPaid: accrued.toFixed(),
    principalPaid: principalPaid.toFixed(),
  };
}
