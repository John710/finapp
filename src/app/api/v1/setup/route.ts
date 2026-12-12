import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { createUserAccount } from "@/lib/auth-server";
import { jsonError } from "@/lib/auth-session";
import { passwordTooLong } from "@/lib/credentials";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { getReqLang } from "@/lib/i18n-server";
import { clientIp, rateLimited } from "@/lib/rate-limit";
import { withDbLock } from "@/lib/server/db-lock";

/**
 * The first run: the instance has no account yet, so the person in front of
 * it creates the administrator. Registration is never open afterwards —
 * everybody else joins through an invite link, exactly as in HomeHub and
 * Familee. The count check and the creation run under the database lease
 * (server/db-lock.ts, the HomeHub pattern), so racing setups in different
 * processes still produce exactly one administrator; the creation itself is
 * marked internal, which keeps the auth create hook out of the way.
 */

interface SetupBody {
  login?: string;
  password?: string;
  language?: string;
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as SetupBody;
  const lang = body.language || getReqLang(request.headers) || env.DEFAULT_LANG || "en";
  if (!body.login || !body.password) {
    return jsonError("auth.invalid_credentials", lang, 400);
  }
  if (passwordTooLong(body.password)) {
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
      login: body.login as string,
      password: body.password as string,
      language: lang,
      role: "admin",
      internalCreate: true,
      bootstrap: true,
    });
    return NextResponse.json({ success: true });
  });
}
