import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth-server";
import { getUserRow, jsonError, profilePayload, toWebHeaders } from "@/lib/auth-session";
import { getReqLang } from "@/lib/i18n-server";

/**
 * Restores the session on load: the session cookie is the only credential,
 * and better-auth refreshes it server-side as it ages.
 */
export async function POST(request: NextRequest) {
  const lang = getReqLang(request.headers);
  const sess = await auth.api.getSession({ headers: toWebHeaders(request) });
  if (!sess?.user) {
    return jsonError("auth.invalid_refresh_token", lang, 401);
  }
  const user = await getUserRow(Number(sess.user.id));
  if (!user) {
    return jsonError("auth.user_not_found", lang, 401);
  }
  return NextResponse.json({ user: profilePayload(user) });
}
