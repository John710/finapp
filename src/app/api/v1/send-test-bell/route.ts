import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, resolveUser } from "@/lib/auth-session";
import { t } from "@/lib/i18n-server";
import { createNotification } from "@/lib/server/notify";

/** POST /api/v1/send-test-bell — drops a test entry into the caller's bell. */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const lang = await getUserLang(resolved.user.userId);
  await createNotification({
    userId: resolved.user.userId,
    type: "test",
    title: t("notifications.bell_test", {}, lang),
    message: t("notifications.bell_test_body", {}, lang),
    data: { url: "/" },
  });
  return NextResponse.json({ success: true });
}
