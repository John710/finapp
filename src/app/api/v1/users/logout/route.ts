import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth-server";
import { forwardCookies, toWebHeaders } from "@/lib/auth-session";

/**
 * Public on purpose: logout must work with an expired session cookie too,
 * otherwise the server-side session row would survive.
 */
export async function POST(request: NextRequest) {
  const response = NextResponse.json({ success: true });
  try {
    const out = await auth.api.signOut({
      headers: toWebHeaders(request),
      returnHeaders: true,
    });
    forwardCookies(response, out.headers);
  } catch {
    // An expired or invalid session signs out locally just the same.
  }
  return response;
}
