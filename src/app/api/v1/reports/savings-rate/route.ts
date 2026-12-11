import Decimal from "decimal.js";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { resolveUser } from "@/lib/auth-session";
import { loadRates, toDisplayNumber } from "@/lib/server/currency";
import { loadFlowRows, sumInBase } from "@/lib/server/reports";
import { visibleAccountIds } from "@/lib/server/visibility";

/** GET /api/v1/reports/savings-rate — income, expense, savings and rate. */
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

  let income = new Decimal(0);
  let expense = new Decimal(0);
  for (const g of rows) {
    const val = sumInBase(g.amount, g.accountCurrency, baseCurrency, rates);
    if (g.type === "income") income = income.plus(val);
    else if (g.type === "expense") expense = expense.plus(val);
  }

  const savings = income.minus(expense);
  const rate = income.gt(0) ? savings.div(income).times(100) : new Decimal(0);
  return NextResponse.json({
    income: toDisplayNumber(income, baseCurrency),
    expense: toDisplayNumber(expense, baseCurrency),
    savings: toDisplayNumber(savings, baseCurrency),
    rate: rate.toDecimalPlaces(2).toNumber(),
    base_currency: baseCurrency,
  });
}
