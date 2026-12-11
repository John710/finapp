import Decimal from "decimal.js";
import { desc, eq, inArray } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { resolveUser, toSnakeKeys } from "@/lib/auth-session";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { loadRates, toDisplayNumber } from "@/lib/server/currency";
import {
  loadInstallmentOccurrences,
  paidInDebtCurrency,
  remainingOnDebt,
} from "@/lib/server/debt-payments";
import { flowSign } from "@/lib/server/flows";
import {
  loadOccurrenceFlags,
  loadVisibleRules,
  serverTodayText,
} from "@/lib/server/recurring-rules";
import {
  mergeOccurrences,
  monthlyEquivalent,
  projectOccurrences,
  shiftDays,
  shiftMonth,
} from "@/lib/server/recurring-schedule";
import { loadFlowRows, sumInBase } from "@/lib/server/reports";
import { visibleAccountIds } from "@/lib/server/visibility";

// The dashboard card answers "what is coming next", so it looks a horizon
// ahead instead of the whole calendar window the projection endpoint allows.
const RECURRING_HORIZON_DAYS = 60;

/**
 * GET /api/v1/reports/dashboard — one payload for the dashboard mount:
 * month summary, trend, net worth, accounts, recent transactions, recurring
 * commitments/upcoming and the debts summary, all in the base currency.
 */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const q = request.nextUrl.searchParams;
  const baseCurrency = q.get("base_currency") || "USD";
  const trendMonths = Math.min(
    Math.max(Number.parseInt(q.get("trend_months") ?? "6", 10) || 6, 1),
    24,
  );
  const networthMonths = Math.min(
    Math.max(Number.parseInt(q.get("networth_months") ?? "12", 10) || 12, 1),
    120,
  );
  const recentLimit = Math.min(
    Math.max(Number.parseInt(q.get("recent_limit") ?? "5", 10) || 5, 1),
    20,
  );
  const upcomingLimit = Math.min(
    Math.max(Number.parseInt(q.get("upcoming_limit") ?? "6", 10) || 6, 1),
    20,
  );

  const rates = await loadRates();
  const visible = await visibleAccountIds(userId);
  const serverToday = serverTodayText();
  const currentMonth = serverToday.slice(0, 7);
  const monthStart = `${currentMonth}-01`;
  const trendStart = `${shiftMonth(currentMonth, -(trendMonths - 1))}-01`;
  const horizon = shiftDays(serverToday, RECURRING_HORIZON_DAYS);

  const toBase = (amount: string | number | Decimal, currency: string | null) =>
    sumInBase(amount, currency, baseCurrency, rates);
  const display = (value: Decimal) => toDisplayNumber(value, baseCurrency);

  const [monthRows, trendRows, accountRows, recentRows, recurringRules, debtRows, installments] =
    await Promise.all([
      loadFlowRows(visible, { mode: "parentOnly", from: monthStart, to: serverToday }),
      loadFlowRows(visible, { mode: "parentOnly", from: trendStart, to: serverToday }),
      db
        .select({
          account: schema.accounts,
          ownerDisplayUsername: schema.users.displayUsername,
          ownerUsername: schema.users.username,
        })
        .from(schema.accounts)
        .innerJoin(schema.users, eq(schema.users.id, schema.accounts.userId))
        .where(inArray(schema.accounts.id, visible.length ? visible : [-1])),
      db
        .select({
          tx: schema.transactions,
          accountName: schema.accounts.name,
          accountCurrency: schema.accounts.currency,
          categoryName: schema.categories.name,
          categoryColor: schema.categories.color,
          categoryIcon: schema.categories.icon,
          ownerDisplayUsername: schema.users.displayUsername,
        })
        .from(schema.transactions)
        .leftJoin(schema.accounts, eq(schema.accounts.id, schema.transactions.accountId))
        .leftJoin(schema.categories, eq(schema.categories.id, schema.transactions.categoryId))
        .leftJoin(schema.users, eq(schema.users.id, schema.transactions.userId))
        .where(inArray(schema.transactions.accountId, visible.length ? visible : [-1]))
        .orderBy(desc(schema.transactions.date), desc(schema.transactions.createdAt))
        .limit(recentLimit),
      loadVisibleRules(userId),
      db
        .select({
          debt: schema.debts,
          ownerDisplayUsername: schema.users.displayUsername,
          ownerUsername: schema.users.username,
        })
        .from(schema.debts)
        .innerJoin(schema.users, eq(schema.users.id, schema.debts.userId)),
      loadInstallmentOccurrences(userId, serverToday, horizon),
    ]);

  // Accounts of the caller plus shared ones, most permissive grant wins.
  const shares = await db
    .select()
    .from(schema.entityShares)
    .where(eq(schema.entityShares.entityType, "account"));
  const accountsById = new Map<number, Record<string, unknown>>();
  for (const row of accountRows) {
    const acc = row.account;
    const applicable = shares.filter(
      (s) =>
        s.entityId === acc.id &&
        s.ownerId === acc.userId &&
        (s.sharedWith === userId || s.sharedWith === null),
    );
    const access =
      acc.userId === userId
        ? "owner"
        : applicable.some((s) => s.permission === "edit")
          ? "edit"
          : (applicable[0]?.permission ?? "view");
    if (acc.userId !== userId && applicable.length === 0) continue;
    const existing = accountsById.get(acc.id);
    if (existing && existing.access === "edit" && access !== "edit") continue;
    accountsById.set(acc.id, {
      ...(toSnakeKeys(acc) as Record<string, unknown>),
      owner_login: acc.userId === userId ? null : (row.ownerUsername ?? row.ownerDisplayUsername),
      is_shared: acc.userId === userId ? shares.some((s) => s.entityId === acc.id) : false,
      access,
    });
  }
  const accounts = [...accountsById.values()].sort((a, b) => {
    const aa = a as { is_archived?: boolean; sort_order?: number; created_at?: string };
    const bb = b as { is_archived?: boolean; sort_order?: number; created_at?: string };
    if (aa.is_archived !== bb.is_archived) return aa.is_archived ? 1 : -1;
    if (aa.sort_order !== bb.sort_order) return (aa.sort_order ?? 0) - (bb.sort_order ?? 0);
    return String(bb.created_at ?? "").localeCompare(String(aa.created_at ?? ""));
  });

  let monthIncome = new Decimal(0);
  let monthExpense = new Decimal(0);
  for (const g of monthRows) {
    const val = toBase(g.amount, g.accountCurrency);
    if (g.type === "income") monthIncome = monthIncome.plus(val);
    else if (g.type === "expense") monthExpense = monthExpense.plus(val);
  }

  const trendMap = new Map<
    string,
    { month: string; income: Decimal; expense: Decimal; transfer: Decimal }
  >();
  for (const g of trendRows) {
    if (!trendMap.has(g.month)) {
      trendMap.set(g.month, {
        month: g.month,
        income: new Decimal(0),
        expense: new Decimal(0),
        transfer: new Decimal(0),
      });
    }
    const m = trendMap.get(g.month) as NonNullable<
      typeof trendMap extends Map<string, infer V> ? V : never
    >;
    const val = toBase(g.amount, g.accountCurrency);
    if (g.type === "income") m.income = m.income.plus(val);
    else if (g.type === "expense") m.expense = m.expense.plus(val);
    else if (g.type === "transfer") m.transfer = m.transfer.plus(val);
  }

  let currentTotal = new Decimal(0);
  for (const acc of accounts) {
    currentTotal = currentTotal.plus(
      toBase(
        String((acc as { balance?: string }).balance ?? 0),
        String((acc as { currency?: string }).currency ?? baseCurrency),
      ),
    );
  }

  const allFlowRows = await loadFlowRows(visible, { mode: "parentOnly" });
  const flowByMonth = new Map<string, Decimal>();
  for (const g of allFlowRows) {
    const val = toBase(g.amount, g.accountCurrency).times(flowSign(g.type));
    flowByMonth.set(g.month, (flowByMonth.get(g.month) ?? new Decimal(0)).plus(val));
  }

  const monthsList: string[] = [];
  for (let i = networthMonths - 1; i >= 0; i--) monthsList.push(shiftMonth(currentMonth, -i));
  const lastMonth = monthsList[monthsList.length - 1] as string;
  let suffixFlow = new Decimal(0);
  for (const [m, f] of flowByMonth) {
    if (m > lastMonth) suffixFlow = suffixFlow.plus(f);
  }
  const netWorth: { month: string; balance: number }[] = [];
  let bal = currentTotal.minus(suffixFlow);
  for (let i = monthsList.length - 1; i >= 0; i--) {
    netWorth.unshift({ month: monthsList[i] as string, balance: display(bal) });
    bal = bal.minus(flowByMonth.get(monthsList[i] as string) ?? new Decimal(0));
  }

  // Debts visible to the caller (own + shared), outstanding in base currency.
  const openDebtsAll = debtRows.filter((r) => {
    const d = r.debt;
    if (d.userId === userId) return true;
    return true; // filtered below against shares for shared rows
  });
  const myDebtShares = await db
    .select()
    .from(schema.entityShares)
    .where(eq(schema.entityShares.entityType, "debt"));
  const openDebts = openDebtsAll.filter((r) => {
    const d = r.debt;
    if (d.status === "paid") return false;
    if (d.userId === userId) return true;
    return myDebtShares.some(
      (s) =>
        s.entityId === d.id &&
        s.ownerId === d.userId &&
        (s.sharedWith === userId || s.sharedWith === null),
    );
  });
  let owed = new Decimal(0);
  let lent = new Decimal(0);
  if (openDebts.length > 0) {
    const payments = await db
      .select()
      .from(schema.debtPayments)
      .where(
        inArray(
          schema.debtPayments.debtId,
          openDebts.map((r) => r.debt.id),
        ),
      );
    const paymentsByDebt = new Map<number, typeof payments>();
    for (const p of payments) {
      const list = paymentsByDebt.get(p.debtId) ?? [];
      list.push(p);
      paymentsByDebt.set(p.debtId, list);
    }
    for (const { debt: d } of openDebts) {
      const debtCurrency = d.currency || baseCurrency;
      const paid = paidInDebtCurrency(paymentsByDebt.get(d.id) ?? [], debtCurrency, rates);
      const val = toBase(remainingOnDebt(d.amount, paid), debtCurrency);
      if (d.type === "borrow") owed = owed.plus(val);
      else lent = lent.plus(val);
    }
  }

  const activeRules = recurringRules.filter((r) => r.is_active);
  const flags = await loadOccurrenceFlags(activeRules.map((r) => r.id as number));
  let commitments = new Decimal(0);
  for (const rule of activeRules) {
    if (rule.type !== "expense") continue;
    commitments = commitments.plus(
      toBase(monthlyEquivalent(rule), (rule.currency as string) || baseCurrency),
    );
  }
  const upcoming = mergeOccurrences(
    projectOccurrences(activeRules, flags, serverToday, horizon),
    installments,
  )
    .filter((o) => !o.paid && !o.skipped)
    .slice(0, upcomingLimit);

  return NextResponse.json({
    month_summary: {
      income: display(monthIncome),
      expense: display(monthExpense),
      net: display(monthIncome.minus(monthExpense)),
    },
    total_balance: display(currentTotal),
    trend: [...trendMap.values()]
      .sort((a, b) => a.month.localeCompare(b.month))
      .map((m) => ({
        month: m.month,
        income: display(m.income),
        expense: display(m.expense),
        transfer: display(m.transfer),
      })),
    net_worth: netWorth,
    accounts,
    recent_transactions: recentRows.map((r) => ({
      ...(toSnakeKeys(r.tx) as Record<string, unknown>),
      account_name: r.accountName,
      account_currency: r.accountCurrency,
      category_name: r.categoryName,
      category_color: r.categoryColor,
      category_icon: r.categoryIcon,
      owner_login: (r.tx.userId as number) === userId ? null : r.ownerDisplayUsername,
    })),
    recurring: {
      monthly_commitments: display(commitments),
      active_count: activeRules.length,
      window: { from: serverToday, to: horizon },
      upcoming,
    },
    debts_summary: {
      owed: display(owed),
      lent: display(lent),
      count: openDebts.length,
    },
    base_currency: baseCurrency,
  });
}
