/**
 * FinApp — invitations: there is no public sign-up. The administrator hands
 * out a link (`/invite?code=...`), and the person behind it creates their own
 * account. The code is random, may expire, and is marked used the moment the
 * account exists — one link, one person.
 */
import { randomUUID } from "node:crypto";
import { and, eq, gt, isNull, lte, or } from "drizzle-orm";
import { db } from "../db/index.ts";
import { schema } from "../db/schema.ts";

/** The storage timestamp format (as in auth-session storageNow, kept local to avoid a cycle). */
function stamp(time = Date.now()): string {
  return new Date(time).toISOString().slice(0, 19).replace("T", " ");
}

/** Epoch ms for a stored timestamp string (any dialect), or NaN. */
function storedTime(value: unknown): number {
  const str = String(value ?? "").trim();
  if (!str) return Number.NaN;
  const iso = str.replace(" ", "T");
  return Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/.test(iso) ? iso : `${iso}Z`);
}

/** The invite behind a code, when it is still unused and unexpired. */
export async function usableInvite(code: unknown) {
  const value = String(code || "").trim();
  if (!value) return null;
  const rows = await db
    .select({
      id: schema.invites.id,
      role: schema.invites.role,
      expiresAt: schema.invites.expiresAt,
      usedAt: schema.invites.usedAt,
    })
    .from(schema.invites)
    .where(eq(schema.invites.code, value))
    .limit(1);
  const invite = rows[0];
  if (!invite || invite.usedAt !== null) return null;
  if (invite.expiresAt !== null && !(storedTime(invite.expiresAt) > Date.now())) return null;
  return invite;
}

export type InviteClaim = { id: number; token: string };

/** Reserve before creation; an interrupted request's lease can be reclaimed after two minutes. */
export async function reserveInvite(id: number): Promise<InviteClaim | null> {
  const token = randomUUID();
  const time = Date.now();
  // Keep the bound's milliseconds: an invite expiring earlier in this same
  // second is already expired, even when stored without fractional seconds.
  const now = new Date(time).toISOString().slice(0, -1).replace("T", " ");
  await db
    .update(schema.invites)
    .set({ reservationToken: token, reservedUntil: stamp(time + 120_000) })
    .where(
      and(
        eq(schema.invites.id, id),
        isNull(schema.invites.usedAt),
        or(isNull(schema.invites.expiresAt), gt(schema.invites.expiresAt, now)),
        or(
          isNull(schema.invites.reservationToken),
          isNull(schema.invites.reservedUntil),
          lte(schema.invites.reservedUntil, now),
        ),
      ),
    );
  // Read only our new token: the claim predicate no longer matches after the
  // write, and MySQL has no UPDATE RETURNING. A competing lease cannot own it.
  const [reserved] = await db
    .select({ token: schema.invites.reservationToken })
    .from(schema.invites)
    .where(eq(schema.invites.id, id))
    .limit(1);
  return reserved?.token === token ? { id, token } : null;
}

/** Consume only after the user exists; late session failures must not reopen an invite. */
export async function commitInvite(claim: InviteClaim, userId: number): Promise<void> {
  await db
    .update(schema.invites)
    .set({
      usedAt: stamp(),
      usedBy: userId,
      reservationToken: null,
      reservedUntil: null,
    })
    .where(
      and(
        eq(schema.invites.id, claim.id),
        eq(schema.invites.reservationToken, claim.token),
        isNull(schema.invites.usedAt),
      ),
    );
}

/** A stale request can release only its own lease, never a successor's reservation. */
export async function releaseInvite(claim: InviteClaim): Promise<void> {
  await db
    .update(schema.invites)
    .set({ reservationToken: null, reservedUntil: null })
    .where(
      and(
        eq(schema.invites.id, claim.id),
        eq(schema.invites.reservationToken, claim.token),
        isNull(schema.invites.usedAt),
      ),
    );
}
