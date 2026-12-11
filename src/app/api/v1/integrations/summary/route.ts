import Decimal from "decimal.js";
import { and, asc, eq, inArray, ne } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { resolveUser } from "@/lib/auth-session";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { loadRates, toDisplayNumber } from "@/lib/server/currency";
import {
  loadInstallmentOccurrences,
  paidInDebtCurrency,
  remainingOnDebt,
} from "@/lib/server/debt-payments";
import {
  loadOccurrenceFlags,
  loadVisibleRules,
  serverTodayText,
} from "@/lib/server/recurring-rules";
import { mergeOccurrences, projectOccurrences, shiftDays } from "@/lib/server/recurring-schedule";
import { loadFlowRows, sumInBase } from "@/lib/server/reports";
import { visibleAccountIds } from "@/lib/server/visibility";

/** How far ahead the "upcoming payments" list looks. */
const HORIZON_DAYS = 60;
/** The most rows each list may carry. */
const MAX_ROWS = 20;

/**
 * GET /api/v1/integrations/summary — what another app of the household
 * (HomeHub) needs to draw a finance widget. The caller is a personal API
 * token, so the data is exactly what its owner sees in FinApp, and nothing
 * else.
 */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const q = request.nextUrl.searchParams;
  const upcomingLimit = Math.min(
    Math.max(Number.parseInt(q.get("upcoming_limit") ?? "6", 10) || 6, 1),
    MAX_ROWS,
  );
  const categoriesLimit = Math.min(
    Math.max(Number.parseInt(q.get("categories_limit") ?? "6", 10) || 6, 1),
    MAX_ROWS,
  );

  const [rates, visible, meRows] = await Promise.all([
    loadRates(),
    visibleAccountIds(userId),
    db
      .select({ baseCurrency: schema.users.baseCurrency })
      .from(schema.users)
      .where(eq(schema.users.id, userId))
      .limit(1),
  ]);
  const baseCurrency = q.get("base_currency") || meRows[0]?.baseCurrency || "USD";
  const serverToday = serverTodayText();
  const monthStart = `${serverToday.slice(0, 7)}-01`;

  const toBase = (amount: string | number | Decimal, currency: string | null) =>
    sumInBase(amount, currency, baseCurrency, rates);
  const display = (value: Decimal) => toDisplayNumber(value, baseCurrency);

  const [monthRows, accountRows, categoryRows, budgetRows, debtRows] = await Promise.all([
    loadFlowRows(visible, { mode: "parentOnly", from: monthStart, to: serverToday }),
    visible.length
      ? db
          .select()
          .from(schema.accounts)
          .where(and(inArray(schema.accounts.id, visible), eq(schema.accounts.isArchived, false)))
          .orderBy(asc(schema.accounts.sortOrder), asc(schema.accounts.name))
      : Promise.resolve([]),
    loadFlowRows(visible, {
      mode: "parentOnly",
      from: monthStart,
      to: serverToday,
      type: "expense",
    }),
    db
      .select({
        id: schema.budgets.id,
        categoryId: schema.budgets.categoryId,
        amount: schema.budgets.amount,
        period: schema.budgets.period,
        categoryName: schema.categories.name,
        categoryColor: schema.categories.color,
      })
      .from(schema.budgets)
      .leftJoin(schema.categories, eq(schema.categories.id, schema.budgets.categoryId))
      .where(eq(schema.budgets.userId, userId)),
    db
      .select()
      .from(schema.debts)
      .where(and(eq(schema.debts.userId, userId), ne(schema.debts.status, "paid"))),
  ]);

  const openDebts = debtRows;

  let income = new Decimal(0);
  let expense = new Decimal(0);
  for (const row of monthRows) {
    const value = toBase(row.amount, row.accountCurrency);
    if (row.type === "income") income = income.plus(value);
    else if (row.type === "expense") expense = expense.plus(value);
  }

  let total = new Decimal(0);
  const accounts = accountRows.map((account) => {
    const balance = toBase(account.balance, account.currency);
    total = total.plus(balance);
    return {
      id: account.id,
      name: account.name,
      type: account.type,
      // The balance is converted to the base currency, so that is the currency it is in.
      currency: baseCurrency,
      balance: display(balance),
      native_currency: account.currency,
      color: account.color,
      icon: account.icon,
    };
  });

  const categoryTotals = new Map<
    number,
    { id: number; name: string | null; color: string | null; amount: Decimal }
  >();
  for (const row of categoryRows) {
    if (row.categoryId === null) continue;
    const current = categoryTotals.get(row.categoryId) ?? {
      id: row.categoryId,
      name: row.categoryName,
      color: row.categoryColor,
      amount: new Decimal(0),
    };
    current.amount = current.amount.plus(toBase(row.amount, row.accountCurrency));
    categoryTotals.set(row.categoryId, current);
  }
  const topCategories = [...categoryTotals.values()]
    .sort((a, b) => b.amount.comparedTo(a.amount))
    .slice(0, categoriesLimit)
    .map((category) => ({
      id: category.id,
      name: category.name,
      color: category.color,
      amount: display(category.amount),
    }));

  // Budgets: what was spent in the current month against each limit.
  const budgets: {
    id: number;
    name: string | null;
    color: string | null;
    limit: number;
    spent: number;
    percent: number;
  }[] = [];
  if (budgetRows.length > 0) {
    const spentByCategory = new Map<number, Decimal>();
    for (const row of monthRows) {
      if (row.type !== "expense" || row.categoryId === null) continue;
      const current = spentByCategory.get(row.categoryId) ?? new Decimal(0);
      spentByCategory.set(row.categoryId, current.plus(toBase(row.amount, row.accountCurrency)));
    }
    for (const budget of budgetRows) {
      const limit = toBase(budget.amount, baseCurrency);
      // Keyed by category (the old code looked up by budget id — a latent bug).
      const spent =
        budget.categoryId !== null
          ? (spentByCategory.get(budget.categoryId) ?? new Decimal(0))
          : new Decimal(0);
      budgets.push({
        id: budget.id,
        name: budget.categoryName,
        color: budget.categoryColor,
        limit: display(limit),
        spent: display(spent),
        percent: limit.gt(0) ? Math.round(spent.div(limit).toNumber() * 100) : 0,
      });
    }
  }

  // Debts: what is still outstanding, and the next due dates.
  const payments = openDebts.length
    ? await db
        .select()
        .from(schema.debtPayments)
        .where(
          inArray(
            schema.debtPayments.debtId,
            openDebts.map((d) => d.id),
          ),
        )
    : [];
  const paymentsByDebt = new Map<number, typeof payments>();
  for (const payment of payments) {
    const list = paymentsByDebt.get(payment.debtId) ?? [];
    list.push(payment);
    paymentsByDebt.set(payment.debtId, list);
  }
  let owed = new Decimal(0);
  let lent = new Decimal(0);
  for (const debt of openDebts) {
    const currency = debt.currency || baseCurrency;
    const paid = paidInDebtCurrency(paymentsByDebt.get(debt.id) ?? [], currency, rates);
    const value = toBase(remainingOnDebt(debt.amount, paid), currency);
    if (debt.type === "borrow") owed = owed.plus(value);
    else lent = lent.plus(value);
  }

  // Upcoming payments: the active recurring rules and the debt installments,
  // merged and ordered exactly as the dashboard's own list.
  const horizon = shiftDays(serverToday, HORIZON_DAYS);
  const rules = await loadVisibleRules(userId);
  const activeRules = rules.filter((rule) => rule.is_active);
  const flags = await loadOccurrenceFlags(activeRules.map((r) => r.id as number));
  const installments = await loadInstallmentOccurrences(userId, serverToday, horizon);
  const upcoming = mergeOccurrences(
    projectOccurrences(activeRules, flags, serverToday, horizon),
    installments,
  )
    .filter((occurrence) => !occurrence.paid && !occurrence.skipped)
    .slice(0, upcomingLimit)
    .map((occurrence) => ({
      id: occurrence.rule_id ?? occurrence.installment_id,
      name: occurrence.name ?? occurrence.category_name ?? "",
      date: occurrence.date,
      amount: display(
        toBase(occurrence.amount as string, (occurrence.currency as string) || baseCurrency),
      ),
      type: occurrence.type ?? "expense",
    }));

  return NextResponse.json({
    base_currency: baseCurrency,
    total_balance: display(total),
    month: {
      income: display(income),
      expense: display(expense),
      net: display(income.minus(expense)),
    },
    accounts,
    top_categories: topCategories,
    budgets,
    debts: {
      owed: display(owed),
      lent: display(lent),
      count: openDebts.length,
      next: openDebts
        .filter((debt) => debt.dueDate)
        .slice(0, upcomingLimit)
        .map((debt) => ({
          id: debt.id,
          name: debt.name,
          type: debt.type,
          date: debt.dueDate,
          amount: display(toBase(debt.amount, debt.currency || baseCurrency)),
        })),
    },
    upcoming,
  });
}
