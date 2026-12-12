/**
 * FinApp — cookie-authenticated API mutations accept only trusted browser origins
 * (the HomeHub lib/mutation-origin.ts pattern).
 *
 * The session cookie rides along on same-site requests, so a mutating /api/v1 call
 * must come from the app's own origin (BETTER_AUTH_URL, plus TRUSTED_ORIGINS for
 * sibling deployments) or carry no browser origin at all (a non-browser client).
 * With no trusted origin configured, the request's own host is the origin. Fetch
 * Metadata covers browsers that send no Origin: cross-site and same-site requests
 * without one are refused. The proxy may exempt an authenticated API-token
 * identity; an Authorization header alone grants no exemption here.
 */
import { env } from "../env.ts";

const trusted = new Set(
  [env.BETTER_AUTH_URL, ...env.TRUSTED_ORIGINS.split(",")]
    .map((value) => (value ?? "").trim())
    .filter(Boolean)
    .map((value) => {
      try {
        return new URL(value).origin;
      } catch {
        return "";
      }
    })
    .filter(Boolean),
);

/** These handlers create accounts or delegate authority to a better-auth cookie. */
export function requiresCookieAuthority(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, "");
  return (
    path.startsWith("/api/v1/auth/") ||
    path === "/api/v1/setup" ||
    path.startsWith("/api/v1/invite/") ||
    path === "/api/v1/users/logout" ||
    path === "/api/v1/users/sessions" ||
    path.startsWith("/api/v1/users/sessions/") ||
    path === "/api/v1/users/linked-account"
  );
}

/** The rejection response, or null when the mutation may proceed. */
export function rejectUntrustedMutation(request: Request): Response | null {
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  let allowed: boolean;
  if (origin !== null) {
    allowed = trusted.has(origin);
    if (!allowed && trusted.size === 0) {
      // No configured origin: the site itself is the only trusted origin.
      try {
        const host = request.headers.get("host");
        allowed = host !== null && new URL(origin).host === host;
      } catch {
        allowed = false;
      }
    }
  } else {
    allowed = site !== "cross-site" && site !== "same-site";
  }
  if (!allowed) {
    return Response.json({ error: "FORBIDDEN", message: "Forbidden" }, { status: 403 });
  }
  return null;
}
