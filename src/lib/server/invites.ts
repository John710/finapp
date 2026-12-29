/**
 * FinApp — invitations: there is no public sign-up. The administrator hands
 * out a link (`/invite?code=...`), and the person behind it creates their own
 * account. The code is random, may expire, and is marked used the moment the
 * account exists — one link, one person.
 */
import { and, eq } from "drizzle-orm";
import { db, dialect } from "../../db/index.ts";
import { schema } from "../../db/schema.ts";
import { affectedRows } from "../db-result.ts";
import {
  createInviteCreationGuard,
  createInviteLease,
  type InviteClaim as SharedInviteClaim,
  unreferencedUserWhere,
} from "../invite-lease.ts";

/** The storage timestamp format (as in session storageNow, kept local to avoid a cycle). */
function stamp(time: number): string {
  return new Date(time).toISOString().slice(0, -1).replace("T", " ");
}

/** Epoch ms for a stored timestamp string (any dialect), or NaN. */
function storedTime(value: unknown): number {
  const str = String(value ?? "").trim();
  if (!str) return Number.NaN;
  const iso = str.replace(" ", "T");
  return Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/.test(iso) ? iso : `${iso}Z`);
}

/** The invite behind a code, when it is still unused and unexpired. */
export async function inspectInvite(code: unknown) {
  const value = String(code || "").trim();
  if (!value) return { status: "invalid" } as const;
  const rows = await db
    .select({
      id: schema.invites.id,
      role: schema.invites.role,
      email: schema.invites.email,
      expiresAt: schema.invites.expiresAt,
      usedAt: schema.invites.usedAt,
    })
    .from(schema.invites)
    .where(eq(schema.invites.code, value))
    .limit(1);
  const invite = rows[0];
  if (!invite) return { status: "invalid" } as const;
  if (invite.usedAt !== null) return { status: "used" } as const;
  if (invite.expiresAt !== null && !(storedTime(invite.expiresAt) > Date.now()))
    return { status: "expired" } as const;
  return { status: "ready", invite } as const;
}

export async function usableInvite(code: unknown) {
  const result = await inspectInvite(code);
  return result.status === "ready" ? result.invite : null;
}

export type InviteClaim = SharedInviteClaim<number>;

/** FinApp stores numeric account IDs and string-mode UTC timestamps. */
const lifecycle = createInviteLease<number, number>({
  columns: {
    id: schema.invites.id,
    consumedAt: schema.invites.usedAt,
    consumedBy: schema.invites.usedBy,
    expiresAt: schema.invites.expiresAt,
    reservationToken: schema.invites.reservationToken,
    reservedUntil: schema.invites.reservedUntil,
  },
  time: stamp,
  update: (patch, where) =>
    db
      .update(schema.invites)
      .set({
        reservationToken: patch.reservationToken,
        reservedUntil: patch.reservedUntil === null ? null : stamp(patch.reservedUntil),
        ...(patch.consumedAt === undefined
          ? {}
          : { usedAt: patch.consumedAt === null ? null : stamp(patch.consumedAt) }),
        ...(patch.consumedBy === undefined ? {} : { usedBy: patch.consumedBy }),
      })
      .where(where),
});

export const reserveInvite = lifecycle.reserve;
export const commitInvite = lifecycle.commit;
export const releaseInvite = lifecycle.release;
export const finalizeInvite = lifecycle.finalize;
export const rollbackCreatedInvite = lifecycle.rollbackCreated;

export const inviteCreationGuard = createInviteCreationGuard(lifecycle, {
  async matchesIdentity(userId, email) {
    const [row] = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(and(eq(schema.users.id, userId), eq(schema.users.email, email)))
      .limit(1);
    return !!row;
  },
  async hasAuthority(userId) {
    const [accounts, sessions] = await Promise.all([
      db
        .select({ id: schema.account.id })
        .from(schema.account)
        .where(eq(schema.account.userId, userId))
        .limit(1),
      db
        .select({ id: schema.session.id })
        .from(schema.session)
        .where(eq(schema.session.userId, userId))
        .limit(1),
    ]);
    return accounts.length > 0 || sessions.length > 0;
  },
  async discard(userId, email) {
    return (
      affectedRows(
        await db
          .delete(schema.users)
          .where(
            and(
              eq(schema.users.email, email),
              unreferencedUserWhere(schema.users.id, userId, schema, dialect),
            ),
          ),
      ) > 0
    );
  },
});
