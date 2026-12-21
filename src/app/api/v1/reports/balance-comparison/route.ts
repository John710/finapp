import type Decimal from "decimal.js";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { compareDailyChanges } from "@/lib/server/balance-comparison";
import { convertAmountDecimal, loadRates, toDisplayNumber } from "@/lib/server/currency";
import { flowSign } from "@/lib/server/flows";
import { serverTodayText } from "@/lib/server/recurring-rules";
import { shiftMonth } from "@/lib/server/recurring-schedule";
import { loadFlowRows } from "@/lib/server/reports";
import { visibleAccountIds } from "@/lib/server/visibility";
import { resolveUser } from "@/lib/session";

/** Compare the current month's cumulative movement against prior calendar months. */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;

  const query = request.nextUrl.searchParams;
  const baseCurrency = query.get("base_currency") || "USD";
  const requestedMonths = query.get("months");
  const months = requestedMonths === "3" ? 3 : requestedMonths === "12" ? 12 : 5;
  const asOf = serverTodayText();
  const month = asOf.slice(0, 7);
  const visible = await visibleAccountIds(resolved.user.userId);
  const [rows, rates] = await Promise.all([
    loadFlowRows(visible, {
      mode: "parentOnly",
      postedOnly: true,
      from: `${shiftMonth(month, -months)}-01`,
      to: asOf,
    }),
    loadRates(),
  ]);
  let incompleteCurrency = false;
  const movements = rows.flatMap((row) => {
    const amount = convertAmountDecimal(row.amount, row.accountCurrency, baseCurrency, rates);
    if (amount === null) {
      incompleteCurrency = true;
      return [];
    }
    return [{ date: row.date.slice(0, 10), change: amount.times(flowSign(row.type)) }];
  });
  const { days, monthsUsed } = compareDailyChanges(movements, asOf);
  const display = (amount: Decimal | null) =>
    amount === null ? null : toDisplayNumber(amount, baseCurrency);

  return NextResponse.json({
    base_currency: baseCurrency,
    month,
    as_of: asOf,
    months_used: monthsUsed,
    incomplete_currency: incompleteCurrency,
    days: days.map((item) => ({
      day: item.day,
      current: display(item.current),
      median: display(item.median),
      lower: display(item.lower),
      upper: display(item.upper),
    })),
  });
}
