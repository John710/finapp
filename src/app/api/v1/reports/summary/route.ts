import Decimal from "decimal.js";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { resolveUser } from "@/lib/auth-session";
import { convertAmountDecimal, loadRates } from "@/lib/server/currency";
import { loadFlowRows, sumInBase } from "@/lib/server/reports";
import { visibleAccountIds } from "@/lib/server/visibility";

/** GET /api/v1/reports/summary — income/expense/transfer totals in base currency. */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const visible = await visibleAccountIds(resolved.user.userId);
  const q = request.nextUrl.searchParams;
  const baseCurrency = q.get("base_currency") || "USD";
  const accountId = q.get("account_id") ? Number(q.get("account_id")) : undefined;

  const [rows, rates] = await Promise.all([
    loadFlowRows(visible, {
      mode: "parentOnly",
      from: q.get("from") ?? undefined,
      to: q.get("to") ?? undefined,
      accountId,
    }),
    loadRates(),
  ]);

  let totalIncome = new Decimal(0);
  let totalExpense = new Decimal(0);
  let totalTransfer = new Decimal(0);
  let count = 0;
  let unconvertedCount = 0;

  for (const g of rows) {
    // The incoming leg is the other half of a transfer already counted once.
    if (g.type === "transfer_in") continue;
    count += 1;
    const val = sumInBase(g.amount, g.accountCurrency, baseCurrency, rates);
    if (g.accountType === "crypto" && g.accountCurrency && g.accountCurrency !== baseCurrency) {
      if (convertAmountDecimal(g.amount, g.accountCurrency, baseCurrency, rates) === null) {
        unconvertedCount += 1;
      }
    }
    if (g.type === "income") totalIncome = totalIncome.plus(val);
    else if (g.type === "expense") totalExpense = totalExpense.plus(val);
    else if (g.type === "transfer") totalTransfer = totalTransfer.plus(val);
  }

  return NextResponse.json({
    total_income: totalIncome.toNumber(),
    total_expense: totalExpense.toNumber(),
    total_transfer: totalTransfer.toNumber(),
    net: totalIncome.minus(totalExpense).toNumber(),
    count,
    unconverted_count: unconvertedCount,
    base_currency: baseCurrency,
  });
}
