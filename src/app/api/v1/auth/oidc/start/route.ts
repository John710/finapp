import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth-server";
import { forwardCookies, jsonError } from "@/lib/auth-session";
import { oidcEnabled } from "@/lib/env";
import { getReqLang } from "@/lib/i18n-server";
import { clientIp, rateLimited } from "@/lib/rate-limit";
import { usableInvite } from "@/lib/server/invites";

/**
 * GET /api/v1/auth/oidc/start?invite=<code> — begins the OIDC sign-in.
 *
 * With an invite code (from the invite page's OIDC button) the code is
 * validated and parked in an httpOnly cookie that survives the provider
 * round-trip; the create-user hook reads it, takes the invite atomically
 * and assigns its role. Without a code this is a plain sign-in start for
 * existing accounts. Either way the browser is redirected to the provider
 * through better-auth's standard social sign-in endpoint.
 */
export async function GET(request: NextRequest) {
  const lang = getReqLang(request.headers);
  if (!oidcEnabled) {
    return jsonError("errors.oidc_not_configured", lang, 503);
  }
  if (rateLimited(`oidc-start:${clientIp(request.headers)}`)) {
    return jsonError("errors.too_many_requests", lang, 429);
  }

  const code = request.nextUrl.searchParams.get("invite");
  if (code) {
    const invite = await usableInvite(code);
    if (!invite) return jsonError("errors.invite_invalid", lang, 404);
  }

  const result = (await auth.api.signInSocial({
    body: { provider: "oidc", callbackURL: "/" },
    returnHeaders: true,
  })) as unknown as { response: { url?: string }; headers: Headers };
  const url = result.response?.url;
  if (!url) {
    return jsonError("errors.oidc_start_failed", lang, 502);
  }

  const response = NextResponse.redirect(url, 302);
  forwardCookies(response, result.headers);
  if (code) {
    const secure =
      request.nextUrl.protocol === "https:" || request.headers.get("x-forwarded-proto") === "https";
    response.cookies.set("finapp_oidc_invite", encodeURIComponent(code), {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 600,
      secure,
    });
  }
  return response;
}
