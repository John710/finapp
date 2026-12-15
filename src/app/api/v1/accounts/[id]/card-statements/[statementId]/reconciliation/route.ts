import { and, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, jsonError, parseIdParam, resolveUser, toSnakeKeys } from "@/lib/auth-session";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { type CardStatementLike, reconcileStatement } from "@/lib/server/card-debt";
import { accountForRead } from "@/lib/server/visibility";

type Params = { params: Promise<{ id: string; statementId: string }> };

function statementLike(row: typeof schema.cardStatements.$inferSelect): CardStatementLike {
  return {
    id: row.id,
    periodStart: String(row.periodStart),
    periodEnd: String(row.periodEnd),
    openingDebt: String(row.openingDebt),
    closingDebt: String(row.closingDebt),
    interestCharged: String(row.interestCharged),
    feesCharged: String(row.feesCharged),
    minPayment: row.minPayment === null ? null : String(row.minPayment),
    graceDueAmount: row.graceDueAmount === null ? null : String(row.graceDueAmount),
    dueDate: row.dueDate === null ? null : String(row.dueDate),
  };
}

/** GET .../card-statements/:statementId/reconciliation — bank vs calculated. */
export async function GET(request: NextRequest, { params }: Params) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const lang = await getUserLang(resolved.user.userId);
  const raw = await params;
  const accountId = parseIdParam(raw.id);
  const statementId = parseIdParam(raw.statementId);
  if (accountId === null || statementId === null) {
    return jsonError("errors.invalid_request", lang, 400);
  }
  if (!(await accountForRead(resolved.user.userId, accountId))) {
    return jsonError("errors.account_not_found", lang, 404);
  }
  const rows = await db
    .select()
    .from(schema.cardStatements)
    .where(
      and(
        eq(schema.cardStatements.id, statementId),
        eq(schema.cardStatements.accountId, accountId),
      ),
    )
    .limit(1);
  const current = rows[0];
  if (!current) return jsonError("errors.card_statement_not_found", lang, 404);

  const [statementRows, transactionRows] = await Promise.all([
    db.select().from(schema.cardStatements).where(eq(schema.cardStatements.accountId, accountId)),
    db.select().from(schema.transactions).where(eq(schema.transactions.accountId, accountId)),
  ]);
  const statements = statementRows.map(statementLike);
  const previous =
    statements
      .filter((s) => s.periodEnd < statementLike(current).periodStart)
      .sort((a, b) => (a.periodEnd < b.periodEnd ? 1 : -1))[0] ?? null;
  const result = reconcileStatement({
    statement: statementLike(current),
    previous,
    transactions: transactionRows.map((row) => ({
      id: row.id,
      amount: String(row.amount),
      type: row.type,
      date: String(row.date),
      postingDate: row.postingDate === null ? null : String(row.postingDate),
      operationKind: row.operationKind ?? null,
      postingStatus: row.postingStatus ?? null,
      parentId: row.parentId ?? null,
    })),
  });
  return NextResponse.json(toSnakeKeys(result));
}
