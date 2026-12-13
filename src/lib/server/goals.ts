/**
 * FinApp — savings-goal computation (ADR 0003): the view of a goal with its
 * computed current amount, pace, projection and monthly history, plus the
 * tracking-link resolution the write handlers share. The projection is
 * computed on read from the ledger history, never stored.
 */
import Decimal from "decimal.js";
import { and, eq, gte, inArray, isNull } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { schema } from "../../db/schema.ts";
import { toSnakeKeys } from "../auth-session.ts";
import { convertAmountDecimal, type ExchangeRate, loadRates } from "./currency.ts";
import { paidInDebtCurrency } from "./debt-payments.ts";
import { monthIndex, monthKeyOf, projectGoal } from "./goal-projection.ts";

export const HISTORY_MONTHS = 12;

export type GoalRow = typeof schema.goals.$inferSelect;

export function money(decimal: Decimal): number {
  return decimal.toDecimalPlaces(2).toNumber();
}

export function normalizeDate(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

export function todayText(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The YYYY-MM keys from one month to another, inclusive. */
export function monthRange(startKey: string, endKey: string): string[] {
  const out: string[] = [];
  for (let i = monthIndex(`${startKey}-01`), end = monthIndex(`${endKey}-01`); i <= end; i++) {
    const year = Math.floor(i / 12);
    const month = (i % 12) + 1;
    out.push(`${year}-${String(month).padStart(2, "0")}`);
  }
  return out;
}

export function convertOrRaw(
  amount: Decimal,
  from: string,
  to: string,
  rates: ExchangeRate[],
  what: string,
): Decimal {
  const converted = convertAmountDecimal(amount, from, to, rates);
  if (converted === null) {
    console.warn(`Goal conversion failed: ${from} -> ${to} for ${what}`);
    return new Decimal(amount);
  }
  return converted;
}

interface GoalContext {
  rates: ExchangeRate[];
  today: string;
  accountsById: Map<number, { id: number; name: string; currency: string; balance: string }>;
  debtsById: Map<number, { id: number; name: string; amount: string; currency: string }>;
  paymentsByDebt: Map<number, { id: number; amount: string; currency: string; payMonth: string }[]>;
  netsByAccount: Map<number, Map<string, Decimal>>;
}

/**
 * Everything the computed fields need, fetched in a handful of queries for
 * the whole list: rates, linked accounts and debts, debt payments, and the
 * linked accounts' monthly ledger movement (grouped in JS — portable, where
 * the old SQL used date_trunc).
 */
export async function loadContext(userId: number, goals: GoalRow[]): Promise<GoalContext> {
  const rates = await loadRates();
  const today = todayText();

  const accountIds = [
    ...new Set(
      goals
        .filter((g) => g.trackingType === "account" && g.accountId)
        .map((g) => g.accountId as number),
    ),
  ];
  const debtIds = [
    ...new Set(
      goals.filter((g) => g.trackingType === "debt" && g.debtId).map((g) => g.debtId as number),
    ),
  ];

  const accounts = new Map<
    number,
    { id: number; name: string; currency: string; balance: string }
  >();
  const debts = new Map<number, { id: number; name: string; amount: string; currency: string }>();
  const paymentsByDebt = new Map<
    number,
    { id: number; amount: string; currency: string; payMonth: string }[]
  >();
  const netsByAccount = new Map<number, Map<string, Decimal>>();

  const jobs: Promise<unknown>[] = [];
  if (accountIds.length > 0) {
    jobs.push(
      db
        .select({
          id: schema.accounts.id,
          name: schema.accounts.name,
          currency: schema.accounts.currency,
          balance: schema.accounts.balance,
        })
        .from(schema.accounts)
        .where(and(inArray(schema.accounts.id, accountIds), eq(schema.accounts.userId, userId)))
        .then((rows) => {
          for (const row of rows) accounts.set(row.id, row);
        }),
    );
    const accountGoals = goals.filter((g) => g.trackingType === "account" && g.accountId);
    const earliest = accountGoals.map((g) => String(g.createdAt).slice(0, 7)).sort()[0] as string;
    jobs.push(
      db
        .select({
          accountId: schema.transactions.accountId,
          date: schema.transactions.date,
          type: schema.transactions.type,
          amount: schema.transactions.amount,
        })
        .from(schema.transactions)
        .where(
          and(
            inArray(schema.transactions.accountId, accountIds),
            eq(schema.transactions.userId, userId),
            isNull(schema.transactions.parentId),
            gte(schema.transactions.date, `${earliest}-01`),
          ),
        )
        .then((rows) => {
          for (const row of rows) {
            const month = String(row.date).slice(0, 7);
            let byMonth = netsByAccount.get(row.accountId);
            if (!byMonth) {
              byMonth = new Map();
              netsByAccount.set(row.accountId, byMonth);
            }
            const signed =
              row.type === "income"
                ? new Decimal(row.amount)
                : row.type === "expense" || row.type === "transfer"
                  ? new Decimal(row.amount).negated()
                  : new Decimal(0);
            byMonth.set(month, (byMonth.get(month) ?? new Decimal(0)).plus(signed));
          }
        }),
    );
  }
  if (debtIds.length > 0) {
    jobs.push(
      db
        .select({
          id: schema.debts.id,
          name: schema.debts.name,
          amount: schema.debts.amount,
          currency: schema.debts.currency,
        })
        .from(schema.debts)
        .where(and(inArray(schema.debts.id, debtIds), eq(schema.debts.userId, userId)))
        .then((rows) => {
          for (const row of rows) debts.set(row.id, row);
        }),
    );
    jobs.push(
      db
        .select({
          debtId: schema.debtPayments.debtId,
          id: schema.debtPayments.id,
          amount: schema.debtPayments.amount,
          currency: schema.debtPayments.currency,
          createdAt: schema.debtPayments.createdAt,
        })
        .from(schema.debtPayments)
        .where(inArray(schema.debtPayments.debtId, debtIds))
        .then((rows) => {
          for (const row of rows) {
            const list = paymentsByDebt.get(row.debtId) ?? [];
            list.push({
              id: row.id,
              amount: row.amount,
              currency: row.currency,
              payMonth: String(row.createdAt).slice(0, 7),
            });
            paymentsByDebt.set(row.debtId, list);
          }
        }),
    );
  }
  await Promise.all(jobs);

  return { rates, today, accountsById: accounts, debtsById: debts, paymentsByDebt, netsByAccount };
}

function seriesDeltas(series: { amount: Decimal }[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < series.length; i++) {
    const current = series[i];
    const previous = series[i - 1];
    if (current && previous) {
      out.push(current.amount.minus(previous.amount).toNumber());
    }
  }
  return out;
}

/** The API shape of one goal: the stored row plus computed fields. */
export function goalView(goal: GoalRow, ctx: GoalContext) {
  const { rates, today } = ctx;
  const currency = goal.currency || "USD";
  const target = new Decimal(goal.targetAmount || 0);
  const initial = new Decimal(goal.initialAmount || 0);
  const createdMonth = String(goal.createdAt).slice(0, 7);
  const currentMonth = monthKeyOf(today);
  let current = initial;
  let series: { month: string; amount: Decimal }[];
  let accountName: string | null = null;
  let debtName: string | null = null;

  if (goal.trackingType === "account" && goal.accountId && ctx.accountsById.has(goal.accountId)) {
    const account = ctx.accountsById.get(goal.accountId) as NonNullable<
      GoalContext["accountsById"] extends Map<number, infer V> ? V : never
    >;
    accountName = account.name;
    current = convertOrRaw(
      new Decimal(account.balance || 0),
      account.currency,
      currency,
      rates,
      `account ${account.id}`,
    );
    const nets = ctx.netsByAccount.get(goal.accountId) ?? new Map<string, Decimal>();
    let value = initial;
    series = monthRange(createdMonth, currentMonth).map((month) => {
      const net = nets.get(month);
      if (net) {
        value = value.plus(
          convertOrRaw(net, account.currency, currency, rates, `account ${account.id}`),
        );
      }
      return { month, amount: value };
    });
  } else if (goal.trackingType === "debt" && goal.debtId && ctx.debtsById.has(goal.debtId)) {
    const debt = ctx.debtsById.get(goal.debtId) as NonNullable<
      GoalContext["debtsById"] extends Map<number, infer V> ? V : never
    >;
    debtName = debt.name;
    const payments = ctx.paymentsByDebt.get(goal.debtId) ?? [];
    current = paidInDebtCurrency(payments, currency, rates, (p, pCurrency) => {
      console.warn(
        `Goal debt payment conversion failed: ${pCurrency} -> ${currency} for payment ${p.id}`,
      );
    });
    const paidByMonth = new Map<string, Decimal>();
    let beforeCreation = new Decimal(0);
    for (const p of payments) {
      const converted = convertOrRaw(
        new Decimal(p.amount),
        p.currency || currency,
        currency,
        rates,
        `payment ${p.id}`,
      );
      if (p.payMonth < createdMonth) {
        beforeCreation = beforeCreation.plus(converted);
      } else {
        paidByMonth.set(
          p.payMonth,
          (paidByMonth.get(p.payMonth) ?? new Decimal(0)).plus(converted),
        );
      }
    }
    let value = beforeCreation;
    series = monthRange(createdMonth, currentMonth).map((month) => {
      const paid = paidByMonth.get(month);
      if (paid) value = value.plus(paid);
      return { month, amount: value };
    });
  } else {
    series =
      createdMonth === currentMonth
        ? [{ month: currentMonth, amount: initial }]
        : [
            { month: createdMonth, amount: initial },
            { month: currentMonth, amount: initial },
          ];
  }

  const movements = goal.trackingType === "manual" ? [] : seriesDeltas(series);
  const projection = projectGoal({
    current: current.toNumber(),
    target: target.toNumber(),
    movements,
    targetDate: normalizeDate(goal.targetDate),
    today,
  });
  const progress = target.gt(0) ? Math.round(current.div(target).times(100).toNumber()) : 0;

  return {
    ...(toSnakeKeys(goal) as Record<string, unknown>),
    current_amount: money(current),
    progress,
    pace: projection.pace,
    projected_date: projection.projectedDate,
    monthly_needed: projection.monthlyNeeded,
    remaining_amount: money(new Decimal(projection.remaining)),
    reached: projection.reached,
    history: series.slice(-HISTORY_MONTHS).map((point) => ({
      month: point.month,
      amount: money(point.amount),
    })),
    account_name: accountName,
    debt_name: debtName,
  };
}

async function ownedAccount(userId: number, id: number) {
  const rows = await db
    .select({
      id: schema.accounts.id,
      name: schema.accounts.name,
      currency: schema.accounts.currency,
      balance: schema.accounts.balance,
    })
    .from(schema.accounts)
    .where(and(eq(schema.accounts.id, id), eq(schema.accounts.userId, userId)))
    .limit(1);
  return rows[0] ?? null;
}

async function ownedDebt(userId: number, id: number) {
  const rows = await db
    .select({
      id: schema.debts.id,
      name: schema.debts.name,
      amount: schema.debts.amount,
      currency: schema.debts.currency,
    })
    .from(schema.debts)
    .where(and(eq(schema.debts.id, id), eq(schema.debts.userId, userId)))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * Resolves the tracking link of a goal write. Returns { account, debt } or
 * { error: [status, localeKey] }.
 */
export async function resolveTracking(
  userId: number,
  trackingType: string,
  accountId: number | null,
  debtId: number | null,
) {
  if (trackingType === "account") {
    if (!accountId) return { error: [400, "errors.goal_link_required"] as [number, string] };
    const account = await ownedAccount(userId, accountId);
    if (!account) return { error: [404, "errors.account_not_found"] as [number, string] };
    return { account, debt: null };
  }
  if (trackingType === "debt") {
    if (!debtId) return { error: [400, "errors.goal_link_required"] as [number, string] };
    const debt = await ownedDebt(userId, debtId);
    if (!debt) return { error: [404, "errors.debt_not_found"] as [number, string] };
    return { account: null, debt };
  }
  return { account: null, debt: null };
}
