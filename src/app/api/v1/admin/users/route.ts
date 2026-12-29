import { desc, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db/index";
import { schema } from "@/db/schema";
import { isAccountLogin, normalizeAccountEmail } from "@/lib/account-login";
import { createUserAccount } from "@/lib/auth";
import { passwordTooLong } from "@/lib/credentials";
import { NEW_PASSWORD_MIN } from "@/lib/profile-contract";
import { getUserLang, isApiStatus, jsonError, resolveUser } from "@/lib/session";

/** GET /api/v1/admin/users — admin only. */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  if (resolved.user.role !== "admin") {
    return jsonError("errors.admin_only", await getUserLang(resolved.user.userId), 403);
  }
  const rows = await db
    .select({
      id: schema.users.id,
      username: schema.users.username,
      displayUsername: schema.users.displayUsername,
      role: schema.users.role,
      createdAt: schema.users.createdAt,
      twoFactorEnabled: schema.users.twoFactorEnabled,
    })
    .from(schema.users)
    .orderBy(desc(schema.users.createdAt));
  return NextResponse.json(
    rows.map((r) => ({
      id: r.id,
      login: r.displayUsername ?? r.username,
      role: r.role,
      created_at: r.createdAt,
      totp_enabled: Boolean(r.twoFactorEnabled),
    })),
  );
}

const createUserBody = z.object({
  login: z.string(),
  email: z.string(),
  password: z.string(),
  role: z.enum(["admin", "user"]).optional(),
});

/** POST /api/v1/admin/users — admin creates an account (registration stays closed). */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const lang = await getUserLang(resolved.user.userId);
  if (resolved.user.role !== "admin") {
    return jsonError("errors.admin_only", lang, 403);
  }
  const parsed = createUserBody.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("errors.invalid_request", lang, 400);
  const { login, password, role } = parsed.data;
  if (!isAccountLogin(login)) return jsonError("registration.invalidLogin", lang, 400);
  const email = normalizeAccountEmail(parsed.data.email);
  if (!email) return jsonError("registration.invalidEmail", lang, 400);
  if (password.length < NEW_PASSWORD_MIN) return jsonError("auth.password_too_short", lang, 400);
  if (passwordTooLong(password)) {
    return jsonError("auth.password_too_long", lang, 400);
  }
  try {
    const userId = await createUserAccount({
      login,
      email,
      password,
      role: role || "user",
      internalCreate: true,
    });
    const rows = await db
      .select({
        id: schema.users.id,
        username: schema.users.username,
        displayUsername: schema.users.displayUsername,
        role: schema.users.role,
        createdAt: schema.users.createdAt,
      })
      .from(schema.users)
      .where(eq(schema.users.id, userId))
      .limit(1);
    const row = rows[0] as (typeof rows)[number];
    return NextResponse.json(
      {
        id: row.id,
        login: row.displayUsername ?? row.username,
        role: row.role,
        created_at: row.createdAt,
      },
      { status: 201 },
    );
  } catch (err) {
    const code = (err as { body?: { code?: string } } | null)?.body?.code;
    if (code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL") {
      return jsonError("registration.emailTaken", lang, 409);
    }
    if (code === "USERNAME_IS_ALREADY_TAKEN" || isApiStatus(err, 409) || isApiStatus(err, 422)) {
      return jsonError("registration.loginTaken", lang, 409);
    }
    throw err;
  }
}
