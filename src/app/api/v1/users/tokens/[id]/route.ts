import { eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, jsonError, resolveUser } from "@/lib/auth-session";
import { deleteReturning } from "@/lib/db/helpers";
import { schema } from "@/lib/db/schema";

/** DELETE /api/v1/users/tokens/:id */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const id = Number((await params).id);
  const deleted = await deleteReturning(
    schema.apiTokens,
    schema.apiTokens.id,
    id,
    eq(schema.apiTokens.userId, resolved.user.userId),
  );
  if (!deleted) {
    return jsonError("errors.token_not_found", await getUserLang(resolved.user.userId), 404);
  }
  return new NextResponse(null, { status: 204 });
}
