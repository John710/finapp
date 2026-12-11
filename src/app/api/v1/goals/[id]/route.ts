import { and, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, jsonError, parseIdParam, resolveUser, storageNow } from "@/lib/auth-session";
import { updateReturning } from "@/lib/db/helpers";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { errorBody } from "@/lib/i18n-server";
import { goalView, loadContext, resolveTracking } from "@/lib/server/goals";

interface GoalBody {
  name?: string;
  target_amount?: number;
  initial_amount?: number;
  currency?: string;
  target_date?: string | null;
  tracking_type?: string;
  account_id?: number | null;
  debt_id?: number | null;
  archived?: boolean;
}

/** PUT /api/v1/goals/:id — partial update (omitted fields keep stored values). */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const id = parseIdParam((await params).id);
  if (id === null) return jsonError("errors.invalid_request", lang, 400);
  const body = (await request.json().catch(() => ({}))) as GoalBody;

  const existingRows = await db
    .select()
    .from(schema.goals)
    .where(and(eq(schema.goals.id, id), eq(schema.goals.userId, userId)))
    .limit(1);
  const existing = existingRows[0];
  if (!existing) return jsonError("errors.goal_not_found", lang, 404);

  const trackingType = body.tracking_type ?? existing.trackingType;
  const link = await resolveTracking(
    userId,
    trackingType,
    body.account_id !== undefined ? body.account_id : existing.accountId,
    body.debt_id !== undefined ? body.debt_id : existing.debtId,
  );
  if ("error" in link && link.error) {
    return NextResponse.json(errorBody(link.error[1], {}, lang), { status: link.error[0] });
  }
  const account = "account" in link ? link.account : null;
  const debt = "debt" in link ? link.debt : null;

  const patch: Partial<typeof schema.goals.$inferInsert> = {
    name: body.name ?? existing.name,
    targetAmount: String(body.target_amount ?? existing.targetAmount),
    initialAmount: String(body.initial_amount ?? existing.initialAmount),
    currency: body.currency ?? existing.currency,
    targetDate: body.target_date !== undefined ? body.target_date : existing.targetDate,
    trackingType,
    accountId: account ? account.id : null,
    debtId: debt ? debt.id : null,
    updatedAt: storageNow(),
  };
  if (body.archived === true) patch.archivedAt = storageNow();
  if (body.archived === false) patch.archivedAt = null;

  const updated = await updateReturning(
    schema.goals,
    schema.goals.id,
    id,
    patch,
    eq(schema.goals.userId, userId),
  );
  if (!updated) return jsonError("errors.goal_not_found", lang, 404);
  const ctx = await loadContext(userId, [updated]);
  return NextResponse.json(goalView(updated, ctx));
}

/** DELETE /api/v1/goals/:id — archive (soft delete). */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const id = parseIdParam((await params).id);
  if (id === null) return jsonError("errors.invalid_request", lang, 400);
  const stamp = storageNow();
  const updated = await updateReturning(
    schema.goals,
    schema.goals.id,
    id,
    { archivedAt: stamp, updatedAt: stamp },
    eq(schema.goals.userId, userId),
  );
  if (!updated) return jsonError("errors.goal_not_found", lang, 404);
  return new NextResponse(null, { status: 204 });
}

/** PATCH is the same partial update; PUT stays for one release (as with recurring rules). */
export const PATCH = PUT;
