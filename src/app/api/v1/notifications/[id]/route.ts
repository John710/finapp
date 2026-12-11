import { and, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { resolveUser } from "@/lib/auth-session";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";

/** DELETE /api/v1/notifications/:id */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const id = Number((await params).id);
  await db
    .delete(schema.notifications)
    .where(
      and(eq(schema.notifications.id, id), eq(schema.notifications.userId, resolved.user.userId)),
    );
  return NextResponse.json({ success: true });
}
