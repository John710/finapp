/**
 * FinApp — invitations: there is no public sign-up. The administrator hands
 * out a link (`/invite?code=...`), and the person behind it creates their own
 * account. The code is random, may expire, and is marked used the moment the
 * account exists — one link, one person.
 */
import { eq } from "drizzle-orm";
import { db } from "../db/index.ts";
import { schema } from "../db/schema.ts";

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
