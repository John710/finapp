import { desc, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, jsonError, parseIdParam, resolveUser, toSnakeKeys } from "@/lib/auth-session";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { errorBody } from "@/lib/i18n-server";
import { loadRates } from "@/lib/server/currency";
import { getDebtWithAccess, notifyDebtPaid, recordDebtPayment } from "@/lib/server/debt-payments";
import { visibleAccountIds } from "@/lib/server/visibility";

interface PaymentBody {
  amount?: number;
  currency?: string;
  note?: string;
  account_id?: number | null;
}

/** POST /api/v1/debts/:id/payments — books a payment (shared edit allowed). */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const debtId = parseIdParam((await params).id);
  if (debtId === null) return jsonError("errors.invalid_request", lang, 400);
  const body = (await request.json().catch(() => ({}))) as PaymentBody;

  const access = await getDebtWithAccess(userId, debtId);
  if (!access || access.access === "none" || access.access === "view") {
    return jsonError("errors.debt_not_found", lang, 404);
  }
  const rates = await loadRates();
  const recorded = await recordDebtPayment({
    debt: access.debt,
    userId,
    amount: body.amount as number,
    currency: body.currency,
    note: body.note,
    accountId: body.account_id,
    rates,
    log: console,
  });
  if ("error" in recorded && recorded.error) {
    return NextResponse.json(errorBody(`errors.${recorded.error}`, recorded.params ?? {}, lang), {
      status: recorded.error === "account_not_found" ? 404 : 400,
    });
  }
  if (recorded.fullyPaid) await notifyDebtPaid(access.debt);
  return NextResponse.json(toSnakeKeys(recorded.payment), { status: 201 });
}

/** GET /api/v1/debts/:id/payments — account names only for visible accounts. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const debtId = parseIdParam((await params).id);
  if (debtId === null) {
    return jsonError("errors.invalid_request", await getUserLang(userId), 400);
  }

  const access = await getDebtWithAccess(userId, debtId);
  if (!access || access.access === "none") {
    return jsonError("errors.debt_not_found", await getUserLang(userId), 404);
  }
  const visible = await visibleAccountIds(userId);
  const rows = await db
    .select({
      payment: schema.debtPayments,
      accountName: schema.accounts.name,
      accountId: schema.accounts.id,
    })
    .from(schema.debtPayments)
    .leftJoin(schema.accounts, eq(schema.accounts.id, schema.debtPayments.accountId))
    .where(eq(schema.debtPayments.debtId, debtId))
    .orderBy(desc(schema.debtPayments.createdAt));

  return NextResponse.json(
    rows.map((r) => ({
      ...(toSnakeKeys(r.payment) as Record<string, unknown>),
      account_name: r.accountId !== null && visible.includes(r.accountId) ? r.accountName : null,
    })),
  );
}
