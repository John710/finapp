import { and, desc, eq, gte, lte } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import Papa from "papaparse";
import { resolveUser } from "@/lib/auth-session";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { serverTodayText } from "@/lib/server/recurring-rules";

// Guard against CSV formula injection: a note/category that begins with
// =, +, -, @ (or a tab/CR) would be executed as a formula when the export is
// opened in Excel/LibreOffice. Prefix such values with a single quote.
function csvSafe(value: unknown): string {
  if (value === null || value === undefined) return "";
  const s = String(value);
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

/** GET /api/v1/export/csv?from=&to=&account_id=&category_id= — the caller's ledger as CSV. */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const q = request.nextUrl.searchParams;

  const conditions = [eq(schema.transactions.userId, userId)];
  if (q.get("from")) conditions.push(gte(schema.transactions.date, q.get("from") as string));
  if (q.get("to")) conditions.push(lte(schema.transactions.date, q.get("to") as string));
  if (q.get("account_id"))
    conditions.push(eq(schema.transactions.accountId, Number(q.get("account_id"))));
  if (q.get("category_id"))
    conditions.push(eq(schema.transactions.categoryId, Number(q.get("category_id"))));

  const rows = await db
    .select({
      date: schema.transactions.date,
      accountName: schema.accounts.name,
      type: schema.transactions.type,
      categoryName: schema.categories.name,
      amount: schema.transactions.amount,
      currency: schema.accounts.currency,
      note: schema.transactions.note,
    })
    .from(schema.transactions)
    .leftJoin(
      schema.accounts,
      and(
        eq(schema.accounts.id, schema.transactions.accountId),
        eq(schema.accounts.userId, userId),
      ),
    )
    .leftJoin(schema.categories, eq(schema.categories.id, schema.transactions.categoryId))
    .where(and(...conditions))
    .orderBy(desc(schema.transactions.date));

  const csvRows = rows.map((r) => ({
    Date: String(r.date),
    Account: csvSafe(r.accountName),
    Type: r.type,
    Category: csvSafe(r.categoryName),
    Amount: r.amount,
    Currency: r.currency,
    Note: csvSafe(r.note),
  }));

  const csv = Papa.unparse(csvRows, { delimiter: ";", header: true });
  const filename = `finapp_export_${serverTodayText()}.csv`;
  return new NextResponse(`\uFEFF${csv}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
