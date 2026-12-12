/**
 * FinApp — guarding the API's mutations by browser origin.
 *
 * The proxy refuses mutating /api/v1 requests from untrusted browser origins
 * (lib/server/mutation-origin.ts, the HomeHub pattern). The auth endpoints keep
 * better-auth's own origin check; bearer-token requests are exempt there too.
 */

import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { rejectUntrustedMutation } from "@/lib/server/mutation-origin";

export default function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (!pathname.startsWith("/api/v1/")) return NextResponse.next();
  const method = request.method.toUpperCase();
  const mutating = method !== "GET" && method !== "HEAD" && method !== "OPTIONS";
  if (!mutating) return NextResponse.next();
  return rejectUntrustedMutation(request) ?? NextResponse.next();
}

export const config = {
  matcher: ["/api/v1/:path*"],
};
