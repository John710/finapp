import { eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { generateVAPIDKeys } from "web-push";
import { getUserLang, jsonError, resolveUser } from "@/lib/auth-session";
import { encrypt } from "@/lib/crypto";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { withDbLock } from "@/lib/server/db-lock";

/** POST /api/v1/vapid/generate {subject} — fresh VAPID keys; old subscriptions go. */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const body = (await request.json().catch(() => ({}))) as { subject?: string };
  if (!body.subject || !/^[^@\s]+@[^@\s]+$/.test(body.subject)) {
    return jsonError("errors.invalid_request", await getUserLang(resolved.user.userId), 400);
  }
  // Key rotation and the subscription wipe are one section: two parallel
  // regenerations must not leave subscriptions of the overwritten key behind.
  return withDbLock(`vapid-generate:${resolved.user.userId}`, async () => {
    const keys = generateVAPIDKeys();
    const mailtoSubject = `mailto:${body.subject}`;
    await db
      .update(schema.users)
      .set({
        vapidPublicKey: keys.publicKey,
        vapidPrivateKey: encrypt(keys.privateKey),
        vapidSubject: mailtoSubject,
        updatedAt: new Date(),
      })
      .where(eq(schema.users.id, resolved.user.userId));
    await db
      .delete(schema.pushSubscriptions)
      .where(eq(schema.pushSubscriptions.userId, resolved.user.userId));
    return NextResponse.json({ publicKey: keys.publicKey, subject: mailtoSubject });
  });
}
