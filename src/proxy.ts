/**
 * FinApp — guarding the API's mutations by browser origin.
 *
 * The proxy refuses mutating /api/v1 requests from untrusted browser origins
 * (lib/server/mutation-origin.ts, the HomeHub pattern). Only verified API-token
 * identities can bypass this check, on routes that actually use those identities.
 * /api/auth/* retains better-auth's own origin checks.
 */

import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { rejectUntrustedMutation, requiresCookieAuthority } from "@/lib/server/mutation-origin";

export default async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (!pathname.startsWith("/api/v1/")) return NextResponse.next();
  const method = request.method.toUpperCase();
  const mutating = method !== "GET" && method !== "HEAD" && method !== "OPTIONS";
  if (!mutating) return NextResponse.next();
  const rejection = rejectUntrustedMutation(request);
  if (!rejection) return NextResponse.next();

  if (!request.headers.get("authorization")) return rejection;

  // Resolve only otherwise-rejected requests. Trusted browser/non-browser calls
  // keep their single route-level resolution and no auth/database import here.
  const { resolveUser } = await import("@/lib/auth-session");
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  // Cookie-authority handlers cannot use a token to authorize their cookie work.
  return resolved.user.viaApiToken && !requiresCookieAuthority(pathname)
    ? NextResponse.next()
    : rejection;
}

export const config = {
  matcher: ["/api/v1/:path*"],
};
