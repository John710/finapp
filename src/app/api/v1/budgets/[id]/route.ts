import { and, eq, inArray } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { deleteReturning, updateReturning } from "@/db/helpers";
import { db } from "@/db/index";
import { schema } from "@/db/schema";
import { getUserLang, jsonError, parseIdParam, resolveUser, toSnakeKeys } from "@/lib/auth-session";
import { errorBody } from "@/lib/i18n-server";
import { isUniqueViolation } from "@/lib/sql-errors";

interface BudgetBody {
  category_id?: number | null;
  tag_ids?: number[];
  amount?: number;
  currency?: string;
  period?: string;
  start_date?: string;
  is_active?: boolean;
}

async function validateTargets(body: BudgetBody, lang: string): Promise<NextResponse | null> {
  if (!body.category_id && !body.tag_ids?.length) {
    return jsonError("errors.budget_target_required", lang, 400);
  }
  if (body.category_id) {
    const cats = await db
      .select({ id: schema.categories.id })
      .from(schema.categories)
      .where(eq(schema.categories.id, body.category_id))
      .limit(1);
    if (cats.length === 0) return jsonError("errors.category_not_found", lang, 404);
  }
  if (body.tag_ids?.length) {
    const tags = await db
      .select({ id: schema.tags.id })
      .from(schema.tags)
      .where(inArray(schema.tags.id, [...new Set(body.tag_ids)]));
    if (tags.length !== new Set(body.tag_ids).size) {
      return jsonError("errors.invalid_tags", lang, 400);
    }
  }
  return null;
}

/** PUT /api/v1/budgets/:id — owner only; omitted optionals keep stored values. */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const id = parseIdParam((await params).id);
  if (id === null) return jsonError("errors.invalid_request", lang, 400);
  const body = (await request.json().catch(() => ({}))) as BudgetBody;

  const invalid = await validateTargets(body, lang);
  if (invalid) return invalid;

  try {
    const patch: Partial<typeof schema.budgets.$inferInsert> = {
      categoryId: body.category_id || null,
      amount: String(body.amount),
      period: body.period as string,
    };
    if (body.currency !== undefined) patch.currency = body.currency;
    if (body.start_date !== undefined) patch.startDate = body.start_date;
    if (body.is_active !== undefined) patch.isActive = body.is_active;

    const updated = await updateReturning(
      schema.budgets,
      schema.budgets.id,
      id,
      patch,
      eq(schema.budgets.userId, userId),
    );
    if (!updated) return jsonError("errors.budget_not_found", lang, 404);

    await db.delete(schema.budgetTags).where(eq(schema.budgetTags.budgetId, id));
    if (body.tag_ids?.length) {
      await db
        .insert(schema.budgetTags)
        .values([...new Set(body.tag_ids)].map((tagId) => ({ budgetId: id, tagId })));
    }
    return NextResponse.json(toSnakeKeys(updated));
  } catch (err) {
    if (isUniqueViolation(err)) {
      return NextResponse.json(errorBody("errors.duplicate", {}, lang), { status: 409 });
    }
    throw err;
  }
}

/** DELETE /api/v1/budgets/:id — owner only; the owner's share rows go with it. */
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

  const deleted = await deleteReturning(
    schema.budgets,
    schema.budgets.id,
    id,
    eq(schema.budgets.userId, userId),
  );
  if (!deleted) return jsonError("errors.budget_not_found", lang, 404);
  await db
    .delete(schema.entityShares)
    .where(
      and(
        eq(schema.entityShares.entityType, "budget"),
        eq(schema.entityShares.entityId, id),
        eq(schema.entityShares.ownerId, userId),
      ),
    );
  return new NextResponse(null, { status: 204 });
}

/** PATCH is the same partial update; PUT stays for one release (as with recurring rules). */
export const PATCH = PUT;
