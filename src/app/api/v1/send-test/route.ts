import { eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, jsonError, resolveUser } from "@/lib/auth-session";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { t } from "@/lib/i18n-server";
import { rateLimited } from "@/lib/rate-limit";
import { sendPushToAll } from "@/lib/server/notify";

/** POST /api/v1/send-test — sends a test push to the caller's devices. */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  if (rateLimited(`send-test:${userId}`, 5)) {
    return jsonError("errors.too_many_requests", lang, 429);
  }
  const body = (await request.json().catch(() => ({}))) as { message?: string };

  const rows = await db
    .select({
      publicKey: schema.users.vapidPublicKey,
      privateKey: schema.users.vapidPrivateKey,
    })
    .from(schema.users)
    .where(eq(schema.users.id, userId))
    .limit(1);
  if (!rows[0]?.publicKey || !rows[0]?.privateKey) {
    return jsonError("errors.push_not_configured", lang, 503);
  }
  const payload = JSON.stringify({
    title: t("notifications.push_test", {}, lang),
    body: body.message || t("notifications.push_test_body", {}, lang),
    tag: "test",
    data: { url: "/" },
  });
  const result = await sendPushToAll(userId, payload);
  return NextResponse.json({ sent: result.sent, failed: result.failed });
}
