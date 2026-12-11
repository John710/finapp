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
import { passwordTooLong } from "@/lib/credentials";
import { clientIp, rateLimited } from "@/lib/rate-limit";

interface ChangePasswordBody {
  current_password?: string;
  new_password?: string;
}

/** Changes the password; every other session is revoked, this one rotates. */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const body = (await request.json().catch(() => ({}))) as ChangePasswordBody;
  const lang = await getUserLang(userId);

  if (rateLimited(`change-password:${clientIp(request.headers)}`)) {
    return jsonError("errors.too_many_requests", lang, 429);
  }
  if (!body.new_password || passwordTooLong(body.new_password)) {
    return jsonError("auth.password_too_long", lang, 400);
  }
  try {
    const changed = await auth.api.changePassword({
      body: {
        currentPassword: body.current_password ?? "",
        newPassword: body.new_password,
        revokeOtherSessions: true,
      },
      headers: toWebHeaders(request),
      returnHeaders: true,
    });
    const response = NextResponse.json({ success: true });
    forwardCookies(response, changed.headers);
    return response;
  } catch (err) {
    if (!isApiStatus(err, 401) && !isApiStatus(err, 400) && !isApiStatus(err, 403)) throw err;
    return jsonError("auth.invalid_current_password", lang, 401);
  }
}
