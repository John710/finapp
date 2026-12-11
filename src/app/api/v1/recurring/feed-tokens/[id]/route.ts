import { and, eq, isNull } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, jsonError, resolveUser, storageNow } from "@/lib/auth-session";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";

/**
 * DELETE /api/v1/recurring/feed-tokens/:id — revokes the token. The row
 * stays: "this link was alive until X" is worth more than the storage.
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const id = Number((await params).id);
  const updated = await db
    .update(schema.recurringFeedTokens)
    .set({ revokedAt: storageNow() })
    .where(
      and(
        eq(schema.recurringFeedTokens.id, id),
        eq(schema.recurringFeedTokens.userId, resolved.user.userId),
        isNull(schema.recurringFeedTokens.revokedAt),
      ),
    )
    .returning({ id: schema.recurringFeedTokens.id });
  if (updated.length === 0) {
    return jsonError("errors.token_not_found", await getUserLang(resolved.user.userId), 404);
  }
  return new NextResponse(null, { status: 204 });
}
