import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth-server";
import { getUserLang, isApiStatus, jsonError, resolveUser, toWebHeaders } from "@/lib/auth-session";
import { clientIp, rateLimited } from "@/lib/rate-limit";

/**
 * Turns TOTP off. The plugin verifies the password itself (and tracks
 * failures with its own lockout); a code in the body is accepted for
 * contract compatibility but not forwarded (the plugin rejects it).
 */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const lang = await getUserLang(resolved.user.userId);
  if (rateLimited(`2fa-disable:${clientIp(request.headers)}`)) {
    return jsonError("errors.too_many_requests", lang, 429);
  }
  const body = (await request.json().catch(() => ({}))) as { password?: string };
  try {
    await auth.api.disableTwoFactor({
      body: { password: body.password ?? "" },
      headers: toWebHeaders(request),
    });
  } catch (err) {
    if (!isApiStatus(err, 401) && !isApiStatus(err, 400) && !isApiStatus(err, 403)) throw err;
    return jsonError("auth.invalid_current_password", lang, 401);
  }
  return NextResponse.json({ success: true });
}
