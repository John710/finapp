import Decimal from "decimal.js";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { resolveUser } from "@/lib/auth-session";
import { loadRates, toDisplayNumber } from "@/lib/server/currency";
import { loadFlowRows, sumInBase } from "@/lib/server/reports";
import { visibleAccountIds } from "@/lib/server/visibility";

/** GET /api/v1/reports/by-category — per-category totals split by flow type. */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const visible = await visibleAccountIds(resolved.user.userId);
  const q = request.nextUrl.searchParams;
  const baseCurrency = q.get("base_currency") || "USD";

  const [rows, rates] = await Promise.all([
    loadFlowRows(visible, {
      mode: "category",
      from: q.get("from") ?? undefined,
      to: q.get("to") ?? undefined,
      type: q.get("type") ?? undefined,
    }),
    loadRates(),
  ]);

  // Income and expense of the same category are different money: rows are
  // keyed by type + category, and each percentage is a share of its own
  // type's total. Transfer legs are not income and drop out entirely.
  const categoryMap = new Map<
    string,
    {
      id: number | null;
      name: string | null;
      color: string;
      total: Decimal;
      count: number;
      type: string;
    }
  >();
  const totalsByType = new Map<string, Decimal>();

  for (const g of rows) {
    if (g.type === "transfer_in") continue;
    const val = sumInBase(g.amount, g.accountCurrency, baseCurrency, rates);
    totalsByType.set(g.type, (totalsByType.get(g.type) ?? new Decimal(0)).plus(val));

    const key = `${g.type}:${g.categoryId ?? "uncategorized"}`;
    if (!categoryMap.has(key)) {
      categoryMap.set(key, {
        id: g.categoryId,
        name: g.categoryName,
        color: g.categoryColor || "#94a3b8",
        total: new Decimal(0),
        count: 0,
        type: g.type,
      });
    }
    const cat = categoryMap.get(key) as NonNullable<
      typeof categoryMap extends Map<string, infer V> ? V : never
    >;
    cat.total = cat.total.plus(val);
    cat.count += 1;
  }

  const result = [...categoryMap.values()]
    .sort((a, b) => b.total.comparedTo(a.total))
    .map((r) => {
      const typeTotal = totalsByType.get(r.type);
      return {
        ...r,
        total: toDisplayNumber(r.total, baseCurrency),
        percentage:
          typeTotal && typeTotal.gt(0)
            ? r.total.div(typeTotal).times(100).toDecimalPlaces(1).toNumber()
            : 0,
      };
    });

  return NextResponse.json(result);
}
