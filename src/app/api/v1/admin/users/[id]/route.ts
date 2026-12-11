import bcrypt from "bcryptjs";
import { and, count, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, jsonError, parseIdParam, resolveUser, storageNow } from "@/lib/auth-session";
import { passwordTooLong } from "@/lib/credentials";
import { updateReturning } from "@/lib/db/helpers";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { errorBody } from "@/lib/i18n-server";

/** Every credential that outlives a password reset: sessions, API tokens, feed tokens. */
async function revokeUserCredentials(userId: number): Promise<void> {
  await db.delete(schema.session).where(eq(schema.session.userId, userId));
  await db.delete(schema.apiTokens).where(eq(schema.apiTokens.userId, userId));
  await db
    .update(schema.recurringFeedTokens)
    .set({ revokedAt: storageNow() })
    .where(eq(schema.recurringFeedTokens.userId, userId));
}

interface PatchUserBody {
  password?: string;
  role?: string;
  reset_2fa?: boolean;
}

/** PATCH /api/v1/admin/users/:id — role, password reset, 2FA recovery. */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const lang = await getUserLang(resolved.user.userId);
  if (resolved.user.role !== "admin") {
    return jsonError("errors.admin_only", lang, 403);
  }
  const userId = resolved.user.userId;
  const id = parseIdParam((await params).id);
  if (id === null) return jsonError("errors.invalid_request", lang, 400);
  const body = (await request.json().catch(() => ({}))) as PatchUserBody;
  const { password, role, reset_2fa: reset2fa } = body;

  if (password && passwordTooLong(password)) {
    return jsonError("auth.password_too_long", lang, 400);
  }
  if (role === "user" && id === userId) {
    return jsonError("errors.admin_last", lang, 400);
  }
  if (role === "user") {
    const target = await db
      .select({ role: schema.users.role })
      .from(schema.users)
      .where(eq(schema.users.id, id))
      .limit(1);
    if (target[0]?.role === "admin") {
      const counts = await db
        .select({ value: count() })
        .from(schema.users)
        .where(eq(schema.users.role, "admin"));
      if (Number(counts[0]?.value ?? 0) <= 1) {
        return jsonError("errors.admin_last", lang, 400);
      }
    }
  }

  const patch: Partial<typeof schema.users.$inferInsert> = { updatedAt: new Date() };
  let passwordHash: string | null = null;
  if (password) {
    passwordHash = await bcrypt.hash(password, 12);
    patch.passwordHash = passwordHash;
  }
  if (role) patch.role = role;
  if (reset2fa) {
    patch.totpEnabled = false;
    patch.twoFactorEnabled = false;
    patch.totpSecret = null;
    patch.totpFailedAttempts = 0;
    patch.totpLockedUntil = null;
    patch.totpLastStep = null;
  }
  if (Object.keys(patch).length <= 1 && !password && !role && !reset2fa) {
    return NextResponse.json(errorBody("errors.no_fields_to_update", {}, lang), { status: 400 });
  }

  const row = await updateReturning(schema.users, schema.users.id, id, patch);
  if (!row) return jsonError("errors.user_not_found", lang, 404);

  if (reset2fa) {
    await db.delete(schema.twoFactor).where(eq(schema.twoFactor.userId, id));
    console.info({ adminId: userId, userId: id }, "Two-factor authentication reset by admin");
  }
  if (password && passwordHash) {
    await db
      .update(schema.account)
      .set({ password: passwordHash, updatedAt: new Date() })
      .where(and(eq(schema.account.userId, id), eq(schema.account.providerId, "credential")));
    await revokeUserCredentials(id);
  } else if (role === "user") {
    // A demotion already takes effect on the next request (role is read from
    // the database); the sessions are still ended as before.
    await db.delete(schema.session).where(eq(schema.session.userId, id));
  }

  return NextResponse.json({
    id: row.id,
    login: row.displayUsername ?? row.username ?? row.login,
    role: row.role,
    totp_enabled: Boolean(row.totpEnabled),
  });
}

/** DELETE /api/v1/admin/users/:id — never the last admin, never oneself. */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const lang = await getUserLang(resolved.user.userId);
  if (resolved.user.role !== "admin") {
    return jsonError("errors.admin_only", lang, 403);
  }
  const userId = resolved.user.userId;
  const id = parseIdParam((await params).id);
  if (id === null) return jsonError("errors.invalid_request", lang, 400);
  if (id === userId) return jsonError("errors.admin_self_delete", lang, 400);

  const target = await db
    .select({ role: schema.users.role })
    .from(schema.users)
    .where(eq(schema.users.id, id))
    .limit(1);
  const targetRow = target[0];
  if (!targetRow) return jsonError("errors.user_not_found", lang, 404);
  if (targetRow.role === "admin") {
    const counts = await db
      .select({ value: count() })
      .from(schema.users)
      .where(eq(schema.users.role, "admin"));
    if (Number(counts[0]?.value ?? 0) <= 1) {
      return jsonError("errors.admin_last", lang, 400);
    }
  }
  // Entity shares owned or received by the user die with them (FK cascade);
  // their own entities (accounts, transactions, ...) cascade via user_id.
  await db.delete(schema.users).where(eq(schema.users.id, id));
  return new NextResponse(null, { status: 204 });
}
