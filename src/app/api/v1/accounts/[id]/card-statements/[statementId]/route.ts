import { and, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import {
  getUserLang,
  jsonError,
  parseIdParam,
  resolveUser,
  storageNow,
  toSnakeKeys,
} from "@/lib/auth-session";
import { deleteReturning, updateReturning } from "@/lib/db/helpers";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { errorBody } from "@/lib/i18n-server";
import { findStatementOverlap, parseCardStatementBody } from "@/lib/server/card-statements";
import { accountForWrite } from "@/lib/server/visibility";

type Params = { params: Promise<{ id: string; statementId: string }> };
type StatementRow = typeof schema.cardStatements.$inferSelect;

async function findStatement(accountId: number, statementId: number) {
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
  return rows[0];
}

function toBody(row: StatementRow) {
  return {
    period_start: String(row.periodStart),
    period_end: String(row.periodEnd),
    opening_debt: String(row.openingDebt),
    closing_debt: String(row.closingDebt),
    interest_charged: String(row.interestCharged),
    fees_charged: String(row.feesCharged),
    min_payment: row.minPayment === null ? null : String(row.minPayment),
    grace_due_amount: row.graceDueAmount === null ? null : String(row.graceDueAmount),
    due_date: row.dueDate === null ? null : String(row.dueDate),
    source: row.source,
    note: row.note,
  };
}

/** PUT /api/v1/accounts/:id/card-statements/:statementId — patch over the row. */
export async function PUT(request: NextRequest, { params }: Params) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const lang = await getUserLang(resolved.user.userId);
  const raw = await params;
  const accountId = parseIdParam(raw.id);
  const statementId = parseIdParam(raw.statementId);
  if (accountId === null || statementId === null) {
    return jsonError("errors.invalid_request", lang, 400);
  }
  if (!(await accountForWrite(resolved.user.userId, accountId))) {
    return jsonError("errors.account_not_found", lang, 404);
  }
  const current = await findStatement(accountId, statementId);
  if (!current) return jsonError("errors.card_statement_not_found", lang, 404);

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const parsed = parseCardStatementBody({ ...toBody(current), ...body });
  if (!parsed.ok) return jsonError("errors.invalid_request", lang, 400);

  const existing = await db
    .select({
      id: schema.cardStatements.id,
      periodStart: schema.cardStatements.periodStart,
      periodEnd: schema.cardStatements.periodEnd,
    })
    .from(schema.cardStatements)
    .where(eq(schema.cardStatements.accountId, accountId));
  if (findStatementOverlap(existing, { ...parsed.data, id: statementId })) {
    return NextResponse.json(errorBody("errors.card_statement_overlap", {}, lang), { status: 409 });
  }

  const updated = await updateReturning(
    schema.cardStatements,
    schema.cardStatements.id,
    statementId,
    { ...parsed.data, updatedAt: storageNow() },
    eq(schema.cardStatements.accountId, accountId),
  );
  if (!updated) return jsonError("errors.card_statement_not_found", lang, 404);
  return NextResponse.json(toSnakeKeys(updated));
}

/** DELETE /api/v1/accounts/:id/card-statements/:statementId — remove snapshot. */
export async function DELETE(request: NextRequest, { params }: Params) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const lang = await getUserLang(resolved.user.userId);
  const raw = await params;
  const accountId = parseIdParam(raw.id);
  const statementId = parseIdParam(raw.statementId);
  if (accountId === null || statementId === null) {
    return jsonError("errors.invalid_request", lang, 400);
  }
  if (!(await accountForWrite(resolved.user.userId, accountId))) {
    return jsonError("errors.account_not_found", lang, 404);
  }
  const current = await findStatement(accountId, statementId);
  if (!current) return jsonError("errors.card_statement_not_found", lang, 404);
  await deleteReturning(
    schema.cardStatements,
    schema.cardStatements.id,
    statementId,
    eq(schema.cardStatements.accountId, accountId),
  );
  return new NextResponse(null, { status: 204 });
}
