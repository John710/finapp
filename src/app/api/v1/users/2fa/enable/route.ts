import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth-server";
import {
  forwardCookies,
  getUserLang,
  isApiStatus,
  jsonError,
  resolveUser,
  toWebHeaders,
} from "@/lib/auth-session";
import { clientIp, rateLimited } from "@/lib/rate-limit";

/** Confirms enrollment with a TOTP code; the session cookie rotates. */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const lang = await getUserLang(resolved.user.userId);
  if (rateLimited(`2fa-enable:${clientIp(request.headers)}`)) {
    return jsonError("errors.too_many_requests", lang, 429);
  }
  const body = (await request.json().catch(() => ({}))) as { code?: string };
  try {
    const verified = await auth.api.verifyTOTP({
      body: { code: body.code ?? "" },
      headers: toWebHeaders(request),
      returnHeaders: true,
    });
    const response = NextResponse.json({ success: true });
    forwardCookies(response, verified.headers);
    return response;
  } catch (err) {
    if (!isApiStatus(err, 401) && !isApiStatus(err, 400) && !isApiStatus(err, 403)) throw err;
    return jsonError("auth.invalid_totp_code", lang, 400);
  }
}
