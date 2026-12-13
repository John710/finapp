import { and, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { db } from "@/db/index";
import { schema } from "@/db/schema";
import { getUserLang, jsonError, parseIdParam, resolveUser } from "@/lib/auth-session";

/** PATCH /api/v1/notifications/:id/read */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const id = parseIdParam((await params).id);
  if (id === null) {
    return jsonError("errors.invalid_request", await getUserLang(resolved.user.userId), 400);
  }
  await db
    .update(schema.notifications)
    .set({ isRead: true, activeDedupeKey: null })
    .where(
      and(eq(schema.notifications.id, id), eq(schema.notifications.userId, resolved.user.userId)),
    );
  return NextResponse.json({ success: true });
}
