import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db/index";
import { schema } from "@/db/schema";
import { isAccountLogin, normalizeAccountEmail } from "@/lib/account-login";
import { createUserAccount } from "@/lib/auth";
import { passwordTooLong } from "@/lib/credentials";
import { withDbLock } from "@/lib/db-lock";
import { getReqLang } from "@/lib/i18n-server";
import { NEW_PASSWORD_MIN } from "@/lib/profile-contract";
import { clientIp, rateLimited } from "@/lib/rate-limit";
import { jsonError } from "@/lib/session";

/**
 * The first run: the instance has no account yet, so the person in front of
 * it creates the administrator. Registration is never open afterwards —
 * everybody else joins through an invite link, exactly as in HomeHub and
 * Familee. The count check and the creation run under the database lease
 * (server/db-lock.ts, the HomeHub pattern), so racing setups in different
 * processes still produce exactly one administrator; the creation itself is
 * marked internal, which keeps the auth create hook out of the way.
 */

const setupBody = z.object({
  login: z.string().optional(),
  email: z.string().optional(),
  password: z.string().optional(),
  language: z.string().optional(),
});

export async function POST(request: NextRequest) {
  const parsed = setupBody.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("errors.invalid_request", getReqLang(request.headers), 400);
  const { login, password, language } = parsed.data;
  const lang = getReqLang(request.headers, language);
  if (!login || !password) {
    return jsonError("auth.invalid_credentials", lang, 400);
  }
  if (!isAccountLogin(login)) return jsonError("registration.invalidLogin", lang, 400);
  const email = normalizeAccountEmail(parsed.data.email ?? "");
  if (!email) return jsonError("registration.invalidEmail", lang, 400);
  if (password.length < NEW_PASSWORD_MIN) return jsonError("auth.password_too_short", lang, 400);
  if (passwordTooLong(password)) {
    return jsonError("auth.password_too_long", lang, 400);
  }
  if (rateLimited(`setup:${clientIp(request.headers)}`)) {
    return jsonError("errors.too_many_requests", lang, 429);
  }

  return withDbLock("initial-setup", async () => {
    const existing = await db.select({ id: schema.users.id }).from(schema.users).limit(1);
    if (existing.length > 0) {
      return jsonError("auth.setup_done", lang, 409);
    }
    // The first account is the administrator.
    await createUserAccount({
      login,
      email,
      password,
      language: lang,
      role: "admin",
      internalCreate: true,
      bootstrap: true,
    });
    return NextResponse.json({ success: true });
  });
}
