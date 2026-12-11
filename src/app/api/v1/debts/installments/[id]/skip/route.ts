import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, parseIdParam, resolveUser, storageNow } from "@/lib/auth-session";
import { updateReturning } from "@/lib/db/helpers";
import { schema } from "@/lib/db/schema";
import { errorBody } from "@/lib/i18n-server";
import { installmentView } from "@/lib/server/debt-payments";
import { lockInstallment } from "@/lib/server/debts";

function abortBody(key: string, lang: string) {
  return { ...errorBody(`errors.${key}`, {}, lang), code: key };
}

async function setSkipped(request: NextRequest, id: number | null, skipped: boolean) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const lang = await getUserLang(resolved.user.userId);
  if (id === null) {
    return NextResponse.json(abortBody("invalid_request", lang), { status: 400 });
  }
  const locked = await lockInstallment(resolved.user.userId, id);
  if ("key" in locked && locked.key) {
    return NextResponse.json(abortBody(locked.key, lang), { status: locked.status });
  }
  if (!("installment" in locked)) {
    return NextResponse.json(abortBody("installment_not_found", lang), { status: 404 });
  }
  if (locked.installment.status === "paid") {
    return NextResponse.json(abortBody("already_paid", lang), { status: 409 });
  }
  const updated = await updateReturning(schema.debtInstallments, schema.debtInstallments.id, id, {
    status: skipped ? "skipped" : "due",
    updatedAt: storageNow(),
  });
  return NextResponse.json({ installment: installmentView(updated as never) });
}

/** POST /api/v1/debts/installments/:id/skip */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return setSkipped(request, parseIdParam((await params).id), true);
}

/** DELETE /api/v1/debts/installments/:id/skip */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  return setSkipped(request, parseIdParam((await params).id), false);
}
