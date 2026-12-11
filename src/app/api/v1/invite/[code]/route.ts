import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { createUserAccount } from "@/lib/auth-server";
import { isApiStatus, jsonError } from "@/lib/auth-session";
import { passwordTooLong } from "@/lib/credentials";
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
 * happens afterwards with the usual form. The code is presented to the
 * create-user hook (see auth-server.ts), which takes it atomically before
 * inserting: two people cannot share one link, and if the race is lost the
 * refusal surfaces here as invite_used. (If account creation then fails for
 * another reason — say a taken login — the invite stays consumed; the link
 * was spent on the attempt.)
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

  try {
    await createUserAccount({
      login: body.login,
      password: body.password,
      language: lang,
      role: invite.role === "admin" ? "admin" : "user",
      inviteCode: (await params).code,
    });
  } catch (err) {
    if (isApiStatus(err, 409) || isApiStatus(err, 422)) {
      return jsonError("errors.login_taken", lang, 409);
    }
    if (isApiStatus(err, 403)) {
      return jsonError("errors.invite_used", lang, 409);
    }
    throw err;
  }

  return NextResponse.json({ success: true });
}
