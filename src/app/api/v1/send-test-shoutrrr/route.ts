import { eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, jsonError, resolveUser } from "@/lib/auth-session";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { t } from "@/lib/i18n-server";
import { rateLimited } from "@/lib/rate-limit";
import { sendShoutrrr } from "@/lib/server/shoutrrr";

/** POST /api/v1/send-test-shoutrrr — sends a test shoutrrr message. */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  if (rateLimited(`send-test-shoutrrr:${userId}`, 5)) {
    return jsonError("errors.too_many_requests", lang, 429);
  }
  const rows = await db
    .select({ shoutrrrUrl: schema.users.shoutrrrUrl })
    .from(schema.users)
    .where(eq(schema.users.id, userId))
    .limit(1);
  const encryptedShoutrrrUrl = rows[0]?.shoutrrrUrl;
  if (!encryptedShoutrrrUrl) {
    return jsonError("errors.shoutrrr_not_configured", lang, 503);
  }
  await sendShoutrrr(encryptedShoutrrrUrl, {
    title: `FinApp: ${t("notifications.shoutrrr_test", {}, lang)}`,
    message: t("notifications.shoutrrr_test_body", {}, lang),
  });
  return NextResponse.json({ success: true });
}
