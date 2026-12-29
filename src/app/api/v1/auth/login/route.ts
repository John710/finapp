import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { errorBody, getReqLang } from "@/lib/i18n-server";
import { clientIp, rateLimited } from "@/lib/rate-limit";
import {
  forwardCookies,
  getUserRow,
  isApiStatus,
  jsonError,
  mergeCookieHeader,
  profilePayload,
} from "@/lib/session";

interface LoginBody {
  login?: string;
  password?: string;
  totp_code?: string;
  backup_code?: string;
  trust_device?: boolean;
  language?: string;
}

/**
 * POST /api/v1/auth/login {login, password, totp_code?} — the web contract
 * is unchanged from the custom-JWT era: a 401 with totp_required when a
 * second factor is due (the retry presents the code in the same call), and
 * {user} on success. Credentials, sessions and TOTP are better-auth's
 * (src/lib/auth.ts); its cookies are forwarded verbatim.
 *
 * TODO(N3): the failed-login security notification returns with the
 * notifications domain (push/shoutrrr services).
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as LoginBody;
  const lang = getReqLang(request.headers, body.language);
  const login = typeof body.login === "string" ? body.login.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";

  if (rateLimited(`login:${clientIp(request.headers)}`)) {
    return jsonError("errors.too_many_requests", lang, 429);
  }

  let signIn: {
    response: { user: { id: string }; twoFactorRedirect?: boolean };
    headers: Headers;
  };
  try {
    const options = {
      headers: new Headers({ cookie: request.headers.get("cookie") ?? "" }),
      returnHeaders: true as const,
    };
    signIn = (await (login.includes("@")
      ? auth.api.signInEmail({ ...options, body: { email: login, password } })
      : auth.api.signInUsername({
          ...options,
          body: { username: login, password },
        }))) as unknown as typeof signIn;
  } catch (err) {
    // 422 covers a syntactically invalid username (the plugin rejects the
    // value before any lookup): it is still just invalid credentials, and
    // answering differently would leak which usernames even parse.
    if (!isApiStatus(err, 401) && !isApiStatus(err, 400) && !isApiStatus(err, 422)) throw err;
    console.warn({ ip: clientIp(request.headers), reason: "invalid_credentials" }, "Login failed");
    return jsonError("auth.invalid_credentials", lang, 401);
  }

  const response = signIn.response;
  let userId: number;

  if (response.twoFactorRedirect) {
    // Second factor due. Only the verify response's cookies are forwarded
    // on the code path (the sign-in response's cleared session_token would
    // shadow the real one for naive clients).
    const code = body.backup_code || body.totp_code;
    if (!code) {
      const challenge = NextResponse.json(
        { ...errorBody("auth.totp_required", {}, lang), totp_required: true },
        { status: 401 },
      );
      forwardCookies(challenge, signIn.headers);
      return challenge;
    }
    const verifyHeaders = new Headers({ cookie: mergeCookieHeader(request, signIn.headers) });
    const input = {
      body: { code, trustDevice: body.trust_device === true },
      headers: verifyHeaders,
      returnHeaders: true as const,
    };
    const isRejectedCode = (error: unknown) =>
      isApiStatus(error, 400) || isApiStatus(error, 401) || isApiStatus(error, 403);
    type Verification = { response: { user: { id: string } }; headers: Headers };
    let verified: Verification | undefined;
    try {
      verified = (await (body.backup_code ? auth.api.verifyBackupCode : auth.api.verifyTOTP)(
        input,
      )) as unknown as Verification;
    } catch (error) {
      if (!isRejectedCode(error)) throw error;
      // Preserve older clients that supplied a recovery code in totp_code.
      if (!body.backup_code) {
        try {
          verified = (await auth.api.verifyBackupCode(input)) as unknown as Verification;
        } catch (backupError) {
          if (!isRejectedCode(backupError)) throw backupError;
        }
      }
    }
    if (!verified) {
      return NextResponse.json(
        { ...errorBody("auth.invalid_totp_code", {}, lang), totp_required: true },
        { status: 401 },
      );
    }
    userId = Number(verified.response.user.id);
    const user = await getUserRow(userId);
    if (!user) return jsonError("auth.invalid_credentials", lang, 401);
    const result = NextResponse.json({ user: profilePayload(user) });
    forwardCookies(result, verified.headers);
    return result;
  }

  userId = Number(response.user.id);
  const user = await getUserRow(userId);
  if (!user) {
    return jsonError("auth.invalid_credentials", lang, 401);
  }
  const result = NextResponse.json({ user: profilePayload(user) });
  forwardCookies(result, signIn.headers);
  return result;
}
