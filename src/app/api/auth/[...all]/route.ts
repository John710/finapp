import type { NextRequest } from "next/server";
import { auth } from "@/lib/auth-server";

/**
 * FinApp — better-auth's own HTTP surface (sign-in/up, session, two-factor)
 * at /api/auth/*. The account routes the web app uses (/api/v1/auth/*,
 * /api/v1/users/*) are separate handlers with the long-standing contract.
 */
async function handler(request: NextRequest) {
  return auth.handler(request);
}

export { handler as DELETE, handler as GET, handler as PATCH, handler as POST, handler as PUT };
