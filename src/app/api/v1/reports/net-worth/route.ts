import Decimal from "decimal.js";
import { inArray } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { resolveUser } from "@/lib/auth-session";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { loadRates, toDisplayNumber } from "@/lib/server/currency";
import { flowSign } from "@/lib/server/flows";
import { serverTodayText } from "@/lib/server/recurring-rules";
import { shiftMonth } from "@/lib/server/recurring-schedule";
import { loadFlowRows, sumInBase } from "@/lib/server/reports";
import { visibleAccountIds } from "@/lib/server/visibility";

/**
 * GET /api/v1/reports/net-worth?months=&base_currency= — anchored to the
 * CURRENT account balances and walked backwards by the signed monthly flow,
 * so months before the first transaction still show real balances.
 */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const visible = await visibleAccountIds(resolved.user.userId);
  const q = request.nextUrl.searchParams;
  const baseCurrency = q.get("base_currency") || "USD";
  const monthsInt = Math.min(Math.max(Number.parseInt(q.get("months") ?? "12", 10) || 12, 1), 120);

  const rates = await loadRates();

  const accounts = visible.length
    ? await db
        .select({ balance: schema.accounts.balance, currency: schema.accounts.currency })
        .from(schema.accounts)
        .where(inArray(schema.accounts.id, visible))
    : [];
  let currentTotal = new Decimal(0);
  for (const acc of accounts) {
    currentTotal = currentTotal.plus(sumInBase(acc.balance, acc.currency, baseCurrency, rates));
  }

  const flowRows = await loadFlowRows(visible, { mode: "parentOnly" });
  const flowByMonth = new Map<string, Decimal>();
  for (const g of flowRows) {
    const val = sumInBase(g.amount, g.accountCurrency, baseCurrency, rates);
    const signed = val.times(flowSign(g.type));
    flowByMonth.set(g.month, (flowByMonth.get(g.month) ?? new Decimal(0)).plus(signed));
  }

  const currentMonth = serverTodayText().slice(0, 7);
  const monthsList: string[] = [];
  for (let i = monthsInt - 1; i >= 0; i--) monthsList.push(shiftMonth(currentMonth, -i));

  const lastMonth = monthsList[monthsList.length - 1] as string;
  let suffixFlow = new Decimal(0);
  for (const [m, f] of flowByMonth) {
    if (m > lastMonth) suffixFlow = suffixFlow.plus(f);
  }

  const balances: Decimal[] = new Array(monthsList.length);
  let bal = currentTotal.minus(suffixFlow);
  for (let i = monthsList.length - 1; i >= 0; i--) {
    balances[i] = bal;
    bal = bal.minus(flowByMonth.get(monthsList[i] as string) ?? new Decimal(0));
  }

  return NextResponse.json(
    monthsList.map((month, i) => ({
      month,
      change: toDisplayNumber(flowByMonth.get(month) ?? new Decimal(0), baseCurrency),
      balance: toDisplayNumber(balances[i] as Decimal, baseCurrency),
    })),
  );
}
