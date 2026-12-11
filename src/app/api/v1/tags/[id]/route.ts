import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import {
  getUserLang,
  isDuplicateError,
  jsonError,
  resolveUser,
  toSnakeKeys,
} from "@/lib/auth-session";
import { deleteReturning, updateReturning } from "@/lib/db/helpers";
import { schema } from "@/lib/db/schema";
import { errorBody } from "@/lib/i18n-server";
import { catalogAdminResponse } from "@/lib/server/catalog";

/** PUT /api/v1/tags/:id — admin only (the tag is shared by every user). */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const forbidden = await catalogAdminResponse(resolved.user);
  if (forbidden) return forbidden;

  const lang = await getUserLang(resolved.user.userId);
  const id = Number((await params).id);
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
    if (isDuplicateError(err)) {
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
  const id = Number((await params).id);
  const deleted = await deleteReturning(schema.tags, schema.tags.id, id);
  if (!deleted) {
    return jsonError("errors.tag_not_found", lang, 404);
  }
  return new NextResponse(null, { status: 204 });
}
