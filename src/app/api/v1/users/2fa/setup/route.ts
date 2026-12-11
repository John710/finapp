import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { auth } from "@/lib/auth-server";
import {
  forwardCookies,
  getUserLang,
  getUserRow,
  isApiStatus,
  jsonError,
  resolveUser,
  toWebHeaders,
} from "@/lib/auth-session";
import { clientIp, rateLimited } from "@/lib/rate-limit";

/** Starts TOTP enrollment: returns the secret, otpauth URL, QR image and one-time backup codes. */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  if (rateLimited(`2fa-setup:${clientIp(request.headers)}`)) {
    return jsonError("errors.too_many_requests", lang, 429);
  }
  const user = await getUserRow(userId);
  if (user?.twoFactorEnabled) {
    return jsonError("errors.totp_already_enabled", lang, 400);
  }
  const body = (await request.json().catch(() => ({}))) as { password?: string };
  let enabled: { totpURI?: string; backupCodes?: string[] };
  let headers: Headers;
  try {
    const result = (await auth.api.enableTwoFactor({
      body: { password: body.password ?? "" },
      headers: toWebHeaders(request),
      returnHeaders: true,
    })) as unknown as { response: typeof enabled; headers: Headers };
    enabled = result.response;
    headers = result.headers;
  } catch (err) {
    if (!isApiStatus(err, 401) && !isApiStatus(err, 400) && !isApiStatus(err, 403)) throw err;
    return jsonError("auth.invalid_current_password", lang, 401);
  }
  const otpauthUrl = enabled.totpURI ?? "";
  const secret = decodeURIComponent(otpauthUrl.match(/secret=([^&]+)/)?.[1] ?? "");
  const qr = await QRCode.toDataURL(otpauthUrl);
  const response = NextResponse.json({
    secret,
    otpauth_url: otpauthUrl,
    qr,
    backup_codes: enabled.backupCodes ?? [],
  });
  forwardCookies(response, headers);
  return response;
}
