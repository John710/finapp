import { eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, resolveUser, storageNow } from "@/lib/auth-session";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { errorBody } from "@/lib/i18n-server";
import { installmentView } from "@/lib/server/debt-payments";
import { lockInstallment } from "@/lib/server/debts";

function abortBody(key: string, lang: string) {
  return { ...errorBody(`errors.${key}`, {}, lang), code: key };
}

async function setSkipped(request: NextRequest, id: number, skipped: boolean) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const lang = await getUserLang(resolved.user.userId);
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
  const updated = await db
    .update(schema.debtInstallments)
    .set({ status: skipped ? "skipped" : "due", updatedAt: storageNow() })
    .where(eq(schema.debtInstallments.id, id))
    .returning();
  return NextResponse.json({ installment: installmentView(updated[0] as never) });
}

/** POST /api/v1/debts/installments/:id/skip */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return setSkipped(request, Number((await params).id), true);
}

/** DELETE /api/v1/debts/installments/:id/skip */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  return setSkipped(request, Number((await params).id), false);
}
