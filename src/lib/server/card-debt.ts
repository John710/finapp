/**
 * FinApp — credit card debt calculation: pure math over statement snapshots
 * and ledger transactions, no database. The last statement is the anchor
 * (the bank's number wins); posted movements after it move the debt, pending
 * holds only reduce the available limit. Interest is an estimate from the
 * contract terms: purchases in a grace period cost nothing while the grace
 * amount is covered by the due date, cash withdrawals always accrue.
 */
import Decimal from "decimal.js";
import { interestBetween, roundingMode } from "./loan-schedule.ts";
import { isRealDateStr, shiftDays } from "./recurring-schedule.ts";

const D = Decimal.clone({ precision: 40 });

export const OPERATION_KINDS = [
  "regular",
  "purchase",
  "cash_withdrawal",
  "fee",
  "interest_charge",
  "refund",
  "repayment",
  "principal_payment",
  "interest_payment",
] as const;
export const POSTING_STATUSES = ["posted", "pending"] as const;

export interface TransactionKindFields {
  operationKind: string;
  postingDate: string | null;
  postingStatus: string;
}

export type KindParseResult = { ok: true; data: TransactionKindFields } | { ok: false };

/** Parses operation_kind / posting_date / posting_status for insert or merge. */
export function parseTransactionKindFields(body: unknown): KindParseResult {
  if (body === null || typeof body !== "object" || Array.isArray(body)) return { ok: false };
  const record = body as Record<string, unknown>;
  const operationKind = record.operation_kind === undefined ? "regular" : record.operation_kind;
  const postingStatus = record.posting_status === undefined ? "posted" : record.posting_status;
  const postingDate =
    record.posting_date === undefined || record.posting_date === null ? null : record.posting_date;
  if (!(OPERATION_KINDS as readonly unknown[]).includes(operationKind)) return { ok: false };
  if (!(POSTING_STATUSES as readonly unknown[]).includes(postingStatus)) return { ok: false };
  if (postingDate !== null && !isRealDateStr(postingDate)) return { ok: false };
  return {
    ok: true,
    data: {
      operationKind: operationKind as string,
      postingDate: postingDate as string | null,
      postingStatus: postingStatus as string,
    },
  };
}

export interface CardTermsLike {
  creditLimit: string | null;
  graceDays: number | null;
  purchaseRateBps: number | null;
  cashRateBps: number | null;
  dayCount: string | null;
  rounding: string | null;
  paymentPriority: string | null;
}

export interface CardStatementLike {
  id: number;
  periodStart: string;
  periodEnd: string;
  openingDebt: string;
  closingDebt: string;
  interestCharged: string;
  feesCharged: string;
  minPayment: string | null;
  graceDueAmount: string | null;
  dueDate: string | null;
}

export interface CardTransactionLike {
  id: number;
  amount: string;
  type: string;
  date: string;
  postingDate: string | null;
  operationKind: string | null;
  postingStatus: string | null;
  parentId: number | null;
}

export interface CardDebtSnapshot {
  asOf: string;
  anchorStatementId: number | null;
  totalDebt: string;
  pendingHolds: string;
  availableLimit: string | null;
  accruedInterestEstimate: string | null;
  graceAtRisk: string;
  nextPayment: {
    statementId: number;
    dueDate: string;
    minPayment: string | null;
    graceDueAmount: string | null;
  } | null;
}

function dec(value: string | number | null | undefined): Decimal {
  if (value === null || value === undefined || value === "") return new D(0);
  const parsed = new D(value);
  return parsed.isFinite() ? parsed : new D(0);
}

function dateText(value: string | null | undefined): string {
  return value ? String(value).slice(0, 10) : "";
}

export function effectiveDate(tx: CardTransactionLike): string {
  return dateText(tx.postingDate) || dateText(tx.date);
}

function isPosted(tx: CardTransactionLike): boolean {
  return tx.postingStatus !== "pending";
}

/** Signed debt effect of one movement: spending adds debt, inflows reduce it. */
export function debtEffect(tx: CardTransactionLike): Decimal {
  const amount = dec(tx.amount);
  return tx.type === "income" ? amount.negated() : amount;
}

function kindOf(tx: CardTransactionLike): string {
  return tx.operationKind ?? "regular";
}

interface Bucket {
  bucket: "purchase" | "cash" | "fee" | "interest";
  periodKey: string;
  date: string;
  remaining: Decimal;
}

function periodKeyFor(date: string, statements: CardStatementLike[]): string {
  const hit = statements.find((s) => date >= s.periodStart && date <= s.periodEnd);
  return hit ? `stmt:${hit.id}` : "none";
}

function graceDeadlineFor(
  periodKey: string,
  fallbackDate: string,
  statements: CardStatementLike[],
  terms: CardTermsLike,
): string {
  const stmt = statements.find((s) => `stmt:${s.id}` === periodKey);
  if (stmt) {
    if (stmt.dueDate) return stmt.dueDate;
    return shiftDays(stmt.periodEnd, terms.graceDays ?? 0);
  }
  return shiftDays(fallbackDate, terms.graceDays ?? 0);
}

export function calculateCardDebt(input: {
  terms: CardTermsLike | null;
  statements: readonly CardStatementLike[];
  transactions: readonly CardTransactionLike[];
  asOf: string;
  digits?: number;
}): CardDebtSnapshot {
  const asOf = input.asOf;
  const digits = input.digits ?? 2;
  const terms = input.terms;
  const statements = [...input.statements].sort((a, b) =>
    a.periodEnd < b.periodEnd ? -1 : a.periodEnd > b.periodEnd ? 1 : a.id - b.id,
  );
  const anchor = [...statements].reverse().find((s) => s.periodEnd <= asOf) ?? null;

  // Split children are already counted inside their parent amount.
  const movements = input.transactions.filter(
    (tx) => tx.parentId === null || tx.parentId === undefined,
  );
  const posted = movements.filter((tx) => isPosted(tx) && effectiveDate(tx) <= asOf);
  const pending = movements.filter((tx) => !isPosted(tx) && effectiveDate(tx) <= asOf);

  const afterAnchor = posted.filter((tx) => !anchor || effectiveDate(tx) > anchor.periodEnd);
  const totalDebt = dec(anchor?.closingDebt).plus(
    afterAnchor.reduce((sum, tx) => sum.plus(debtEffect(tx)), new D(0)),
  );
  const pendingHolds = pending.reduce((sum, tx) => sum.plus(debtEffect(tx)), new D(0));
  const availableLimit = terms?.creditLimit
    ? dec(terms.creditLimit).minus(totalDebt).minus(pendingHolds)
    : null;

  // --- Interest estimate -------------------------------------------------
  // Buckets are built from all posted movements up to asOf (not only after
  // the anchor): interest already charged inside the anchor statement is
  // excluded by starting accrual at the anchor's period end.
  const events = [...posted].sort((a, b) => {
    const da = effectiveDate(a);
    const db = effectiveDate(b);
    if (da !== db) return da < db ? -1 : 1;
    // Spending before payments on the same day (conservative for grace).
    return (a.type === "income" ? 1 : 0) - (b.type === "income" ? 1 : 0) || a.id - b.id;
  });

  const buckets: Bucket[] = [];
  const priority =
    terms?.paymentPriority === "interest_principal_fees" ||
    terms?.paymentPriority === "principal_interest_fees"
      ? terms.paymentPriority
      : "fees_interest_principal";
  const bucketOrder: Bucket["bucket"][] =
    priority === "interest_principal_fees"
      ? ["interest", "purchase", "cash", "fee"]
      : priority === "principal_interest_fees"
        ? ["purchase", "cash", "interest", "fee"]
        : ["fee", "interest", "purchase", "cash"];
  const purchasePaidByPeriod = new Map<string, Decimal>();
  const paidByPeriod = new Map<string, Decimal>();
  const addPaid = (map: Map<string, Decimal>, key: string, by: Decimal) => {
    map.set(key, (map.get(key) ?? new D(0)).plus(by));
  };

  const allocatePayment = (amountIn: Decimal, date: string) => {
    let remaining = amountIn;
    for (const bucketKind of bucketOrder) {
      if (remaining.lte(0)) break;
      const targets = buckets
        .filter((b) => b.bucket === bucketKind && b.remaining.gt(0))
        .sort((a, b) => (a.date < b.date ? -1 : 1));
      for (const bucket of targets) {
        if (remaining.lte(0)) break;
        const applied = Decimal.min(bucket.remaining, remaining);
        bucket.remaining = bucket.remaining.minus(applied);
        remaining = remaining.minus(applied);
        addPaid(paidByPeriod, bucket.periodKey, applied);
        if (bucket.bucket === "purchase") {
          const deadline = graceDeadlineFor(
            bucket.periodKey,
            bucket.date,
            statements,
            terms ?? ({} as CardTermsLike),
          );
          if (date <= deadline) addPaid(purchasePaidByPeriod, bucket.periodKey, applied);
        }
      }
    }
    // Overpayment beyond all buckets is own funds on the card, not debt.
  };

  for (const tx of events) {
    const date = effectiveDate(tx);
    const amount = dec(tx.amount);
    const kind = kindOf(tx);
    if (tx.type === "income") {
      if (kind === "refund") {
        // A refund reduces the newest matching purchase bucket first.
        const targets = buckets
          .filter((b) => b.bucket === "purchase" && b.remaining.gt(0) && b.date <= date)
          .sort((a, b) => (a.date < b.date ? 1 : -1));
        let remaining = amount;
        for (const bucket of targets) {
          if (remaining.lte(0)) break;
          const applied = Decimal.min(bucket.remaining, remaining);
          bucket.remaining = bucket.remaining.minus(applied);
          remaining = remaining.minus(applied);
        }
        continue;
      }
      if (kind === "interest_payment") {
        // Targeted allocation to the interest bucket only.
        let remaining = amount;
        for (const bucket of buckets.filter((b) => b.bucket === "interest" && b.remaining.gt(0))) {
          if (remaining.lte(0)) break;
          const applied = Decimal.min(bucket.remaining, remaining);
          bucket.remaining = bucket.remaining.minus(applied);
          remaining = remaining.minus(applied);
          addPaid(paidByPeriod, bucket.periodKey, applied);
        }
        if (remaining.gt(0)) allocatePayment(remaining, date);
        continue;
      }
      allocatePayment(amount, date);
      continue;
    }
    const bucketKind: Bucket["bucket"] =
      kind === "cash_withdrawal"
        ? "cash"
        : kind === "fee"
          ? "fee"
          : kind === "interest_charge"
            ? "interest"
            : "purchase";
    buckets.push({
      bucket: bucketKind,
      periodKey: periodKeyFor(date, statements),
      date,
      remaining: amount,
    });
  }

  const graceSatisfied = (periodKey: string, sampleDate: string): boolean => {
    const stmt = statements.find((s) => `stmt:${s.id}` === periodKey);
    const deadline = graceDeadlineFor(
      periodKey,
      sampleDate,
      statements,
      terms ?? ({} as CardTermsLike),
    );
    if (stmt?.graceDueAmount !== null && stmt?.graceDueAmount !== undefined) {
      // Payments allocated to this period by its deadline are approximated by
      // purchase allocations: fee/interest allocations carry no date guard in
      // aggregate here, so use the purchase-side counter plus period total.
      const paid = paidByPeriod.get(periodKey) ?? new D(0);
      return (
        paid.gte(dec(stmt.graceDueAmount)) ||
        (purchasePaidByPeriod.get(periodKey) ?? new D(0)).gte(dec(stmt.graceDueAmount))
      );
    }
    const issued = buckets
      .filter((b) => b.bucket === "purchase" && b.periodKey === periodKey)
      .reduce((sum, b) => sum.plus(b.remaining), new D(0));
    const paidPurchases = purchasePaidByPeriod.get(periodKey) ?? new D(0);
    void deadline;
    // Without a bank grace amount, the period is safe only when every
    // purchase in it has been paid (remaining + paid == issued is implied by
    // construction; remaining zero is the test).
    return stmt ? issued.lte(0) : paidPurchases.gte(0) && issued.lte(0);
  };

  let accrued = new D(0);
  let needsRate = false;
  let graceAtRisk = new D(0);
  const accrualStartFloor = anchor ? anchor.periodEnd : null;
  for (const bucket of buckets) {
    if (bucket.remaining.lte(0)) continue;
    if (bucket.bucket === "purchase") {
      const deadline = graceDeadlineFor(
        bucket.periodKey,
        bucket.date,
        statements,
        terms ?? ({} as CardTermsLike),
      );
      const satisfied = graceSatisfied(bucket.periodKey, bucket.date);
      if (!satisfied && deadline >= asOf) graceAtRisk = graceAtRisk.plus(bucket.remaining);
      if (satisfied) continue;
      const rate = terms?.purchaseRateBps;
      if (rate === null || rate === undefined) {
        needsRate = true;
        continue;
      }
      const from =
        accrualStartFloor && bucket.date < accrualStartFloor ? accrualStartFloor : bucket.date;
      accrued = accrued.plus(
        interestBetween(bucket.remaining, rate, from, asOf, terms?.dayCount ?? "actual365"),
      );
    } else if (bucket.bucket === "cash") {
      const rate = terms?.cashRateBps;
      if (rate === null || rate === undefined) {
        needsRate = true;
        continue;
      }
      const from =
        accrualStartFloor && bucket.date < accrualStartFloor ? accrualStartFloor : bucket.date;
      accrued = accrued.plus(
        interestBetween(bucket.remaining, rate, from, asOf, terms?.dayCount ?? "actual365"),
      );
    }
  }

  const upcoming = statements
    .filter((s) => s.dueDate)
    .sort((a, b) => ((a.dueDate as string) < (b.dueDate as string) ? -1 : 1))
    .find((s) => (s.dueDate as string) >= asOf);

  return {
    asOf,
    anchorStatementId: anchor?.id ?? null,
    totalDebt: totalDebt.toFixed(),
    pendingHolds: pendingHolds.toFixed(),
    availableLimit: availableLimit ? availableLimit.toFixed() : null,
    accruedInterestEstimate: needsRate
      ? null
      : accrued.toDecimalPlaces(digits, roundingMode(terms?.rounding ?? "half_up")).toFixed(),
    graceAtRisk: graceAtRisk.toFixed(),
    nextPayment: upcoming
      ? {
          statementId: upcoming.id,
          dueDate: upcoming.dueDate as string,
          minPayment: upcoming.minPayment,
          graceDueAmount: upcoming.graceDueAmount,
        }
      : null,
  };
}

export interface ReconciliationResult {
  statementId: number;
  expectedClosingDebt: string;
  bankClosingDebt: string;
  variance: string;
  openingVariance: string;
  interestVariance: string;
  feesVariance: string;
  status: "matched" | "rounding" | "discrepancy";
}

export function reconcileStatement(input: {
  statement: CardStatementLike;
  previous: CardStatementLike | null;
  transactions: readonly CardTransactionLike[];
}): ReconciliationResult {
  const { statement, previous } = input;
  const movements = input.transactions.filter(
    (tx) =>
      (tx.parentId === null || tx.parentId === undefined) &&
      isPosted(tx) &&
      (previous
        ? effectiveDate(tx) > previous.periodEnd && effectiveDate(tx) <= statement.periodEnd
        : effectiveDate(tx) >= statement.periodStart && effectiveDate(tx) <= statement.periodEnd),
  );
  const openingExpected = previous ? dec(previous.closingDebt) : dec(statement.openingDebt);
  const movementsSum = movements.reduce((sum, tx) => sum.plus(debtEffect(tx)), new D(0));
  const expected = openingExpected.plus(movementsSum);
  const bank = dec(statement.closingDebt);
  const variance = bank.minus(expected);
  const interestMovements = movements
    .filter((tx) => tx.type !== "income" && kindOf(tx) === "interest_charge")
    .reduce((sum, tx) => sum.plus(dec(tx.amount)), new D(0));
  const feesMovements = movements
    .filter((tx) => tx.type !== "income" && kindOf(tx) === "fee")
    .reduce((sum, tx) => sum.plus(dec(tx.amount)), new D(0));
  const interestVariance = dec(statement.interestCharged).minus(interestMovements);
  const feesVariance = dec(statement.feesCharged).minus(feesMovements);
  const openingVariance = previous
    ? dec(statement.openingDebt).minus(dec(previous.closingDebt))
    : new D(0);
  const tolerance = new D("0.01");
  const allWithin = (values: Decimal[]) => values.every((v) => v.abs().lte(tolerance));
  const allZero =
    variance.eq(0) && interestVariance.eq(0) && feesVariance.eq(0) && openingVariance.eq(0);
  return {
    statementId: statement.id,
    expectedClosingDebt: expected.toFixed(),
    bankClosingDebt: bank.toFixed(),
    variance: variance.toFixed(),
    openingVariance: openingVariance.toFixed(),
    interestVariance: interestVariance.toFixed(),
    feesVariance: feesVariance.toFixed(),
    status: allZero
      ? "matched"
      : allWithin([variance, interestVariance, feesVariance, openingVariance])
        ? "rounding"
        : "discrepancy",
  };
}
