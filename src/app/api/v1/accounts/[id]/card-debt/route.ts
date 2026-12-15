import { desc, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, jsonError, parseIdParam, resolveUser, toSnakeKeys } from "@/lib/auth-session";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import {
  type CardStatementLike,
  type CardTransactionLike,
  calculateCardDebt,
  reconcileStatement,
} from "@/lib/server/card-debt";
import { serverTodayText } from "@/lib/server/recurring-rules";
import { isRealDateStr } from "@/lib/server/recurring-schedule";
import { accountForRead } from "@/lib/server/visibility";

type Params = { params: Promise<{ id: string }> };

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

function transactionLike(row: typeof schema.transactions.$inferSelect): CardTransactionLike {
  return {
    id: row.id,
    amount: String(row.amount),
    type: row.type,
    date: String(row.date),
    postingDate: row.postingDate === null ? null : String(row.postingDate),
    operationKind: row.operationKind ?? null,
    postingStatus: row.postingStatus ?? null,
    parentId: row.parentId ?? null,
  };
}

/**
 * GET /api/v1/accounts/:id/card-debt?as_of=YYYY-MM-DD — debt snapshot from
 * the last statement anchor plus posted movements, pending holds, the next
 * due payment and an interest estimate from the stored terms.
 */
export async function GET(request: NextRequest, { params }: Params) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const lang = await getUserLang(resolved.user.userId);
  const accountId = parseIdParam((await params).id);
  if (accountId === null) return jsonError("errors.invalid_request", lang, 400);
  if (!(await accountForRead(resolved.user.userId, accountId))) {
    return jsonError("errors.account_not_found", lang, 404);
  }
  const asOf = request.nextUrl.searchParams.get("as_of") ?? serverTodayText();
  if (!isRealDateStr(asOf)) return jsonError("errors.invalid_request", lang, 400);

  const [termRows, statementRows, transactionRows] = await Promise.all([
    db.select().from(schema.cardTerms).where(eq(schema.cardTerms.accountId, accountId)).limit(1),
    db
      .select()
      .from(schema.cardStatements)
      .where(eq(schema.cardStatements.accountId, accountId))
      .orderBy(desc(schema.cardStatements.periodEnd), desc(schema.cardStatements.id)),
    db.select().from(schema.transactions).where(eq(schema.transactions.accountId, accountId)),
  ]);

  const termsRow = termRows[0];
  const terms = termsRow
    ? {
        creditLimit: String(termsRow.creditLimit),
        graceDays: termsRow.graceDays,
        purchaseRateBps: termsRow.purchaseRateBps,
        cashRateBps: termsRow.cashRateBps,
        dayCount: termsRow.dayCount,
        rounding: termsRow.rounding,
        paymentPriority: termsRow.paymentPriority,
      }
    : null;
  const statements = statementRows.map(statementLike);
  const transactions = transactionRows.map(transactionLike);
  const snapshot = calculateCardDebt({ terms, statements, transactions, asOf });

  const anchor = statements.find((s) => s.id === snapshot.anchorStatementId) ?? null;
  const previous = anchor
    ? (statements.find((s) => s.periodEnd < anchor.periodStart) ?? null)
    : null;
  const reconciliation = anchor
    ? reconcileStatement({ statement: anchor, previous, transactions })
    : null;

  return NextResponse.json(toSnakeKeys({ ...snapshot, latestReconciliation: reconciliation }));
}
