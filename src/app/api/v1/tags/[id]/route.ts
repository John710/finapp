import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { deleteReturning, updateReturning } from "@/db/helpers";
import { schema } from "@/db/schema";
import { getUserLang, jsonError, parseIdParam, resolveUser, toSnakeKeys } from "@/lib/auth-session";
import { errorBody } from "@/lib/i18n-server";
import { catalogAdminResponse } from "@/lib/server/catalog";
import { isUniqueViolation } from "@/lib/sql-errors";

/** PUT /api/v1/tags/:id — admin only (the tag is shared by every user). */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const forbidden = await catalogAdminResponse(resolved.user);
  if (forbidden) return forbidden;

  const lang = await getUserLang(resolved.user.userId);
  const id = parseIdParam((await params).id);
  if (id === null) return jsonError("errors.invalid_request", lang, 400);
  const body = (await request.json().catch(() => ({}))) as {
    name?: string;
    color?: string | null;
  };
  try {
    const updated = await updateReturning(schema.tags, schema.tags.id, id, {
      name: body.name as string,
      color: body.color ?? null,
    });
    if (!updated) {
      return jsonError("errors.tag_not_found", lang, 404);
    }
    return NextResponse.json(toSnakeKeys(updated));
  } catch (err) {
    if (isUniqueViolation(err)) {
      return NextResponse.json(errorBody("errors.duplicate", {}, lang), { status: 409 });
    }
    throw err;
  }
}

/** DELETE /api/v1/tags/:id — admin only (removes the tag from every ledger). */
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
  const deleted = await deleteReturning(schema.tags, schema.tags.id, id);
  if (!deleted) {
    return jsonError("errors.tag_not_found", lang, 404);
  }
  return new NextResponse(null, { status: 204 });
}

/** PATCH is the same partial update; PUT stays for one release (as with recurring rules). */
export const PATCH = PUT;
