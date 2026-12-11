import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, jsonError, parseIdParam, resolveUser } from "@/lib/auth-session";
import { deleteReturning } from "@/lib/db/helpers";
import { schema } from "@/lib/db/schema";

/** DELETE /api/v1/invites/:id — admin only: withdraw an unused link. */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const lang = await getUserLang(resolved.user.userId);
  if (resolved.user.role !== "admin") {
    return jsonError("errors.not_allowed", lang, 403);
  }
  const id = parseIdParam((await params).id);
  if (id === null) return jsonError("errors.invalid_request", lang, 400);
  const removed = await deleteReturning(schema.invites, schema.invites.id, id);
  if (!removed) return jsonError("errors.invite_not_found", lang, 404);
  return new NextResponse(null, { status: 204 });
}
