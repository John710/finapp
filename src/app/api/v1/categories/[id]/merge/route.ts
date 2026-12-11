import { eq, inArray } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, jsonError, parseIdParam, resolveUser } from "@/lib/auth-session";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { catalogAdminResponse } from "@/lib/server/catalog";

/**
 * POST /api/v1/categories/:id/merge {target_id} — moves every transaction,
 * recurring rule and budget from the source category into the target (admin
 * only: it rewrites every user's rows), then deletes the source. Budgets
 * that would duplicate the same user's target budget of the same period are
 * dropped first.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const forbidden = await catalogAdminResponse(resolved.user);
  if (forbidden) return forbidden;

  const lang = await getUserLang(resolved.user.userId);
  const id = parseIdParam((await params).id);
  if (id === null) return jsonError("errors.invalid_request", lang, 400);
  const body = (await request.json().catch(() => ({}))) as { target_id?: number };
  const targetId = body.target_id ?? 0;

  if (id === targetId) {
    return jsonError("errors.merge_same_target", lang, 400);
  }
  const rows = await db
    .select()
    .from(schema.categories)
    .where(inArray(schema.categories.id, [id, targetId]));
  const source = rows.find((c) => c.id === id);
  const target = rows.find((c) => c.id === targetId);
  if (!source || !target) {
    return jsonError("errors.category_not_found", lang, 404);
  }
  if (source.type !== target.type) {
    return jsonError("errors.merge_type_mismatch", lang, 400);
  }

  const sourceBudgets = await db
    .select()
    .from(schema.budgets)
    .where(eq(schema.budgets.categoryId, id));
  if (sourceBudgets.length > 0) {
    const targetBudgets = await db
      .select({ userId: schema.budgets.userId, period: schema.budgets.period })
      .from(schema.budgets)
      .where(eq(schema.budgets.categoryId, targetId));
    const duplicateIds = sourceBudgets
      .filter((b) => targetBudgets.some((t) => t.userId === b.userId && t.period === b.period))
      .map((b) => b.id);
    if (duplicateIds.length > 0) {
      await db.delete(schema.budgets).where(inArray(schema.budgets.id, duplicateIds));
    }
  }

  await db
    .update(schema.transactions)
    .set({ categoryId: targetId })
    .where(eq(schema.transactions.categoryId, id));
  await db
    .update(schema.recurringRules)
    .set({ categoryId: targetId })
    .where(eq(schema.recurringRules.categoryId, id));
  await db
    .update(schema.budgets)
    .set({ categoryId: targetId })
    .where(eq(schema.budgets.categoryId, id));
  await db.delete(schema.categories).where(eq(schema.categories.id, id));
  return new NextResponse(null, { status: 204 });
}
