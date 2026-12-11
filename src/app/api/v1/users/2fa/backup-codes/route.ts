import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth-server";
import { getUserLang, isApiStatus, jsonError, resolveUser, toWebHeaders } from "@/lib/auth-session";
import { clientIp, rateLimited } from "@/lib/rate-limit";

/**
 * POST /api/v1/users/2fa/backup-codes {password} — regenerates the recovery
 * backup codes (the old set stops working). Requires the current password,
 * like enabling/disabling 2FA itself.
 */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const lang = await getUserLang(resolved.user.userId);
  if (rateLimited(`2fa-backup-codes:${clientIp(request.headers)}`)) {
    return jsonError("errors.too_many_requests", lang, 429);
  }
  const body = (await request.json().catch(() => ({}))) as { password?: string };
  try {
    const result = (await auth.api.generateBackupCodes({
      body: { password: body.password ?? "" },
      headers: toWebHeaders(request),
    })) as unknown as { backupCodes?: string[] };
    return NextResponse.json({ backup_codes: result.backupCodes ?? [] });
  } catch (err) {
    if (!isApiStatus(err, 401) && !isApiStatus(err, 400) && !isApiStatus(err, 403)) throw err;
    return jsonError("auth.invalid_current_password", lang, 401);
  }
}
