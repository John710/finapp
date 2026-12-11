import { eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { resolveUser } from "@/lib/auth-session";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";

/** POST /api/v1/vapid/delete — removes the VAPID keys and every subscription. */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  await db
    .update(schema.users)
    .set({ vapidPublicKey: null, vapidPrivateKey: null, vapidSubject: null, updatedAt: new Date() })
    .where(eq(schema.users.id, resolved.user.userId));
  await db
    .delete(schema.pushSubscriptions)
    .where(eq(schema.pushSubscriptions.userId, resolved.user.userId));
  return NextResponse.json({ success: true });
}
