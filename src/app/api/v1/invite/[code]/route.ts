import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { isAccountLogin, matchesInvitationEmail, normalizeAccountEmail } from "@/lib/account-login";
import { createUserAccount } from "@/lib/auth";
import { passwordTooLong } from "@/lib/credentials";
import { getReqLang } from "@/lib/i18n-server";
import { NEW_PASSWORD_MIN } from "@/lib/profile-contract";
import { clientIp, rateLimited } from "@/lib/rate-limit";
import { inspectInvite, usableInvite } from "@/lib/server/invites";
import { isApiStatus, jsonError } from "@/lib/session";

/** GET /api/v1/invite/:code — public: what the invite page needs before it draws a form. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const lang = getReqLang(request.headers);
  const result = await inspectInvite((await params).code);
  if (result.status === "used") return jsonError("errors.invite_used", lang, 409);
  if (result.status === "expired") return jsonError("suiteAuth.expiredInvitation", lang, 410);
  if (result.status !== "ready") return jsonError("errors.invite_invalid", lang, 404);
  const { invite } = result;
  return NextResponse.json(
    { valid: true, role: invite.role, email: invite.email },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

const acceptInviteBody = z.object({
  login: z.string(),
  email: z.string(),
  password: z.string(),
  language: z.string().optional(),
});

/**
 * POST /api/v1/invite/:code — public: the account is created here; signing in
 * happens afterwards with the usual form. The code is presented to the
 * create-user hook (see auth.ts), which reserves it atomically before
 * inserting: two people cannot share one link, and if the race is lost the
 * refusal surfaces here as invite_used. Failed user creation releases the
 * reservation for a retry; once the user exists the invitation stays consumed.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ code: string }> },
) {
  const parsed = acceptInviteBody.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("errors.invalid_request", getReqLang(request.headers), 400);
  const { login, password, language } = parsed.data;
  const lang = getReqLang(request.headers, language);
  if (!isAccountLogin(login)) return jsonError("registration.invalidLogin", lang, 400);
  const email = normalizeAccountEmail(parsed.data.email);
  if (!email) return jsonError("registration.invalidEmail", lang, 400);
  if (password.length < NEW_PASSWORD_MIN) return jsonError("auth.password_too_short", lang, 400);
  if (passwordTooLong(password)) {
    return jsonError("auth.password_too_long", lang, 400);
  }
  if (rateLimited(`invite:${clientIp(request.headers)}`)) {
    return jsonError("errors.too_many_requests", lang, 429);
  }

  const invite = await usableInvite((await params).code);
  if (!invite) return jsonError("errors.invite_invalid", lang, 404);

  if (!matchesInvitationEmail(invite.email, email)) {
    return jsonError("registration.invitationEmailMismatch", lang, 403);
  }

  try {
    await createUserAccount({
      login,
      email,
      password,
      language: lang,
      role: invite.role === "admin" ? "admin" : "user",
      inviteCode: (await params).code,
    });
  } catch (err) {
    const code = (err as { body?: { code?: string } } | null)?.body?.code;
    if (code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL") {
      return jsonError("registration.emailTaken", lang, 409);
    }
    if (code === "USERNAME_IS_ALREADY_TAKEN" || isApiStatus(err, 409) || isApiStatus(err, 422)) {
      return jsonError("errors.login_taken", lang, 409);
    }
    if (code === "INVITATION_EMAIL_MISMATCH") {
      return jsonError("registration.invitationEmailMismatch", lang, 403);
    }
    if (isApiStatus(err, 403)) {
      return jsonError("errors.invite_used", lang, 409);
    }
    throw err;
  }

  return NextResponse.json({ success: true });
}
