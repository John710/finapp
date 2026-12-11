import Decimal from "decimal.js";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { resolveUser } from "@/lib/auth-session";
import { loadRates, toDisplayNumber } from "@/lib/server/currency";
import { loadFlowRows, sumInBase } from "@/lib/server/reports";
import { visibleAccountIds } from "@/lib/server/visibility";

/** GET /api/v1/reports/trend — monthly income/expense/transfer series. */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const visible = await visibleAccountIds(resolved.user.userId);
  const q = request.nextUrl.searchParams;
  const baseCurrency = q.get("base_currency") || "USD";

  const [rows, rates] = await Promise.all([
    loadFlowRows(visible, {
      mode: "parentOnly",
      from: q.get("from") ?? undefined,
      to: q.get("to") ?? undefined,
    }),
    loadRates(),
  ]);

  const monthMap = new Map<
    string,
    { month: string; income: Decimal; expense: Decimal; transfer: Decimal }
  >();
  for (const g of rows) {
    if (!monthMap.has(g.month)) {
      monthMap.set(g.month, {
        month: g.month,
        income: new Decimal(0),
        expense: new Decimal(0),
        transfer: new Decimal(0),
      });
    }
    const m = monthMap.get(g.month) as NonNullable<
      typeof monthMap extends Map<string, infer V> ? V : never
    >;
    const val = sumInBase(g.amount, g.accountCurrency, baseCurrency, rates);
    if (g.type === "income") m.income = m.income.plus(val);
    else if (g.type === "expense") m.expense = m.expense.plus(val);
    else if (g.type === "transfer") m.transfer = m.transfer.plus(val);
  }

  return NextResponse.json(
    [...monthMap.values()]
      .sort((a, b) => a.month.localeCompare(b.month))
      .map((r) => ({
        month: r.month,
        income: toDisplayNumber(r.income, baseCurrency),
        expense: toDisplayNumber(r.expense, baseCurrency),
        transfer: toDisplayNumber(r.transfer, baseCurrency),
        net: toDisplayNumber(r.income.minus(r.expense), baseCurrency),
      })),
  );
}
