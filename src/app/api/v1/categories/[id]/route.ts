import { eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { deleteReturning, updateReturning } from "@/db/helpers";
import { db } from "@/db/index";
import { schema } from "@/db/schema";
import { getUserLang, jsonError, parseIdParam, resolveUser, toSnakeKeys } from "@/lib/auth-session";
import { errorBody } from "@/lib/i18n-server";
import { sanitizeSvg } from "@/lib/sanitize-svg";
import { catalogAdminResponse } from "@/lib/server/catalog";
import { isUniqueViolation } from "@/lib/sql-errors";

interface CategoryBody {
  name?: string;
  type?: string;
  color?: string | null;
  icon?: string | null;
  icon_custom?: string | null;
  parent_id?: number | null;
}

/** PUT /api/v1/categories/:id — admin only (the category rewrites everyone's rows). */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const forbidden = await catalogAdminResponse(resolved.user);
  if (forbidden) return forbidden;

  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const id = parseIdParam((await params).id);
  if (id === null) return jsonError("errors.invalid_request", lang, 400);
  const body = (await request.json().catch(() => ({}))) as CategoryBody;

  if (body.parent_id) {
    if (body.parent_id === id) {
      return jsonError("errors.category_self_parent", lang, 400);
    }
    const parents = await db
      .select()
      .from(schema.categories)
      .where(eq(schema.categories.id, body.parent_id))
      .limit(1);
    if (parents.length === 0) {
      return jsonError("errors.parent_category_not_found", lang, 404);
    }
    if (parents[0]?.parentId === id) {
      return jsonError("errors.category_cycle", lang, 400);
    }
  }

  try {
    const updated = await updateReturning(schema.categories, schema.categories.id, id, {
      name: body.name as string,
      type: body.type as string,
      color: body.color ?? null,
      icon: body.icon ?? null,
      iconCustom: sanitizeSvg(body.icon_custom),
      parentId: body.parent_id ?? null,
    });
    if (!updated) {
      return jsonError("errors.category_not_found", lang, 404);
    }
    return NextResponse.json(toSnakeKeys(updated));
  } catch (err) {
    if (isUniqueViolation(err)) {
      return NextResponse.json(errorBody("errors.duplicate", {}, lang), { status: 409 });
    }
    throw err;
  }
}

/** DELETE /api/v1/categories/:id — admin only (budgets cascade for every user). */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const forbidden = await catalogAdminResponse(resolved.user);
  if (forbidden) return forbidden;

  const lang = await getUserLang(resolved.user.userId);
  const id = parseIdParam((await params).id);
  if (id === null) return jsonError("errors.invalid_request", lang, 400);
  const deleted = await deleteReturning(schema.categories, schema.categories.id, id);
  if (!deleted) {
    return jsonError("errors.category_not_found", lang, 404);
  }
  return new NextResponse(null, { status: 204 });
}

/** PATCH is the same partial update; PUT stays for one release (as with recurring rules). */
export const PATCH = PUT;
