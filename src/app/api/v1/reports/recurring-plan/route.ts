import Decimal from "decimal.js";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, resolveUser } from "@/lib/auth-session";
import { errorBody } from "@/lib/i18n-server";
import { loadRates, toDisplayNumber } from "@/lib/server/currency";
import { loadOccurrenceFlags, loadVisibleRules } from "@/lib/server/recurring-rules";
import {
  projectOccurrences,
  resolveProjectionWindow,
  shiftMonth,
} from "@/lib/server/recurring-schedule";
import { loadFlowRows, sumInBase } from "@/lib/server/reports";
import { visibleAccountIds } from "@/lib/server/visibility";

function calendarMonths(from: string, to: string): string[] {
  const keys: string[] = [];
  let key = from.slice(0, 7);
  const last = to.slice(0, 7);
  while (key <= last) {
    keys.push(key);
    key = shiftMonth(key, 1);
  }
  return keys;
}

/**
 * GET /api/v1/reports/recurring-plan — plan vs actual for the subscription
 * schedules: the plan is what the active rules ask for in the month
 * (skipped occurrences are not asked for), the actual is what the ledger
 * booked for those rules.
 */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const q = request.nextUrl.searchParams;
  const window = resolveProjectionWindow(q.get("from") ?? "", q.get("to") ?? "");
  if (!window.ok) {
    return NextResponse.json(errorBody(`errors.${window.error}`, {}, lang), { status: 400 });
  }
  const baseCurrency = q.get("base_currency") || "USD";

  const [rules, visible, rates] = await Promise.all([
    loadVisibleRules(userId, { orderByNextDate: false }),
    visibleAccountIds(userId),
    loadRates(),
  ]);
  const activeRules = rules.filter((rule) => rule.is_active);
  const flags = await loadOccurrenceFlags(activeRules.map((r) => r.id as number));

  const months = calendarMonths(window.from, window.to);
  const empty = () =>
    new Map(months.map((key) => [key, { income: new Decimal(0), expense: new Decimal(0) }]));
  const planned = empty();
  const booked = empty();

  for (const occurrence of projectOccurrences(activeRules, flags, window.from, window.to)) {
    if (occurrence.skipped) continue;
    const side = occurrence.type === "income" ? "income" : "expense";
    const bucket = planned.get(occurrence.date.slice(0, 7));
    if (!bucket) continue;
    bucket[side] = bucket[side].plus(
      sumInBase(occurrence.amount as string, occurrence.currency as string, baseCurrency, rates),
    );
  }

  const rows = await loadFlowRows(visible, {
    mode: "parentOnly",
    from: window.from,
    to: window.to,
    recurringOnly: true,
  });
  for (const g of rows) {
    if (g.type !== "income" && g.type !== "expense") continue;
    const bucket = booked.get(g.month);
    if (!bucket) continue;
    bucket[g.type] = bucket[g.type].plus(
      sumInBase(g.amount, g.accountCurrency, baseCurrency, rates),
    );
  }

  const money = (value: Decimal) => toDisplayNumber(value, baseCurrency);
  return NextResponse.json({
    from: window.from,
    to: window.to,
    base_currency: baseCurrency,
    months: months.map((key) => ({
      month: key,
      plan_income: money(planned.get(key)?.income ?? new Decimal(0)),
      plan_expense: money(planned.get(key)?.expense ?? new Decimal(0)),
      actual_income: money(booked.get(key)?.income ?? new Decimal(0)),
      actual_expense: money(booked.get(key)?.expense ?? new Decimal(0)),
    })),
  });
}
