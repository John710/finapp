import Decimal from "decimal.js";
import { eq } from "drizzle-orm";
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
import { deleteReturning, insertReturning, updateReturning } from "@/lib/db/helpers";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { errorBody } from "@/lib/i18n-server";
import { getDebtWithAccess } from "@/lib/server/debt-payments";
import { parseLoanTermsBody } from "@/lib/server/loan-schedule";

type Params = { params: Promise<{ id: string }> };

async function findTerms(debtId: number) {
  const rows = await db
    .select()
    .from(schema.loanTerms)
    .where(eq(schema.loanTerms.debtId, debtId))
    .limit(1);
  return rows[0];
}

/** GET /api/v1/debts/:id/loan-terms — the loan terms, or null when unset. */
export async function GET(request: NextRequest, { params }: Params) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const lang = await getUserLang(resolved.user.userId);
  const debtId = parseIdParam((await params).id);
  if (debtId === null) return jsonError("errors.invalid_request", lang, 400);
  const access = await getDebtWithAccess(resolved.user.userId, debtId);
  if (!access || access.access === "none") return jsonError("errors.debt_not_found", lang, 404);
  const terms = await findTerms(debtId);
  return NextResponse.json(terms ? toSnakeKeys(terms) : null);
}

/** PUT /api/v1/debts/:id/loan-terms — upsert the whole terms row. */
export async function PUT(request: NextRequest, { params }: Params) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const lang = await getUserLang(resolved.user.userId);
  const debtId = parseIdParam((await params).id);
  if (debtId === null) return jsonError("errors.invalid_request", lang, 400);
  const access = await getDebtWithAccess(resolved.user.userId, debtId);
  if (!access || access.access === "none") return jsonError("errors.debt_not_found", lang, 404);
  if (access.access !== "edit") return jsonError("errors.not_allowed", lang, 403);

  const parsed = parseLoanTermsBody(await request.json().catch(() => ({})));
  if (!parsed.ok) {
    return NextResponse.json(errorBody(parsed.error, {}, lang), { status: 400 });
  }
  const existing = await findTerms(debtId);
  const updatedAt = storageNow();
  const saved = existing
    ? await updateReturning(
        schema.loanTerms,
        schema.loanTerms.id,
        existing.id,
        { ...parsed.data, updatedAt },
        eq(schema.loanTerms.debtId, debtId),
      )
    : await insertReturning(
        schema.loanTerms,
        { ...parsed.data, debtId, userId: access.debt.userId, updatedAt },
        schema.loanTerms.id,
      );
  if (!saved) return jsonError("errors.debt_not_found", lang, 404);
  // A stored schedule describes the old contract: drop it when the numbers that
  // built it change, so the next read shows a projection of the new terms.
  const contractChanged =
    !existing ||
    existing.annualRateBps !== parsed.data.annualRateBps ||
    existing.termMonths !== parsed.data.termMonths ||
    existing.paymentType !== parsed.data.paymentType ||
    String(existing.startDate) !== parsed.data.startDate ||
    String(existing.firstPaymentDate) !== parsed.data.firstPaymentDate ||
    existing.dayCount !== parsed.data.dayCount ||
    existing.rounding !== parsed.data.rounding ||
    (existing.contractPayment === null
      ? parsed.data.contractPayment !== null
      : parsed.data.contractPayment === null ||
        !new Decimal(String(existing.contractPayment)).eq(parsed.data.contractPayment));
  if (contractChanged) {
    await db.delete(schema.loanScheduleRows).where(eq(schema.loanScheduleRows.debtId, debtId));
  }
  return NextResponse.json(toSnakeKeys(saved));
}

/** DELETE /api/v1/debts/:id/loan-terms — removes terms and its schedule. */
export async function DELETE(request: NextRequest, { params }: Params) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const lang = await getUserLang(resolved.user.userId);
  const debtId = parseIdParam((await params).id);
  if (debtId === null) return jsonError("errors.invalid_request", lang, 400);
  const access = await getDebtWithAccess(resolved.user.userId, debtId);
  if (!access || access.access === "none") return jsonError("errors.debt_not_found", lang, 404);
  if (access.access !== "edit") return jsonError("errors.not_allowed", lang, 403);
  const existing = await findTerms(debtId);
  if (!existing) return jsonError("errors.loan_terms_not_found", lang, 404);
  await deleteReturning(
    schema.loanTerms,
    schema.loanTerms.id,
    existing.id,
    eq(schema.loanTerms.debtId, debtId),
  );
  return new NextResponse(null, { status: 204 });
}
