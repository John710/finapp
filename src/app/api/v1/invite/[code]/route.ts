import { eq, isNull } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { createUserAccount } from "@/lib/auth-server";
import { isApiStatus, jsonError, storageNow } from "@/lib/auth-session";
import { passwordTooLong } from "@/lib/credentials";
import { updateReturning } from "@/lib/db/helpers";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { getReqLang } from "@/lib/i18n-server";
import { clientIp, rateLimited } from "@/lib/rate-limit";
import { usableInvite } from "@/lib/server/invites";

/** GET /api/v1/invite/:code — public: what the invite page needs before it draws a form. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const lang = getReqLang(request.headers);
  const invite = await usableInvite((await params).code);
  if (!invite) return jsonError("errors.invite_invalid", lang, 404);
  return NextResponse.json({ valid: true, role: invite.role });
}

interface AcceptInviteBody {
  login?: string;
  password?: string;
  language?: string;
}

/**
 * POST /api/v1/invite/:code — public: the account is created here; signing in
 * happens afterwards with the usual form. The invite code is then taken
 * atomically: two people cannot share one link. Losing that race removes the
 * just-created account again (its sessions/accounts cascade with the user row).
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ code: string }> },
) {
  const body = (await request.json().catch(() => ({}))) as AcceptInviteBody;
  const lang = body.language || getReqLang(request.headers) || env.DEFAULT_LANG || "en";
  if (!body.login || !body.password) {
    return jsonError("errors.invalid_request", lang, 400);
  }
  if (passwordTooLong(body.password)) {
    return jsonError("auth.password_too_long", lang, 400);
  }
  if (rateLimited(`invite:${clientIp(request.headers)}`)) {
    return jsonError("errors.too_many_requests", lang, 429);
  }

  const invite = await usableInvite((await params).code);
  if (!invite) return jsonError("errors.invite_invalid", lang, 404);

  let userId: number;
  try {
    userId = await createUserAccount({
      login: body.login,
      password: body.password,
      language: lang,
      role: invite.role === "admin" ? "admin" : "user",
    });
  } catch (err) {
    if (isApiStatus(err, 409) || isApiStatus(err, 422)) {
      return jsonError("errors.login_taken", lang, 409);
    }
    throw err;
  }

  const marked = await updateReturning(
    schema.invites,
    schema.invites.id,
    invite.id,
    { usedAt: storageNow(), usedBy: userId },
    isNull(schema.invites.usedAt),
  );
  if (!marked) {
    await db.delete(schema.users).where(eq(schema.users.id, userId));
    return jsonError("errors.invite_used", lang, 409);
  }
  return NextResponse.json({ success: true });
}
