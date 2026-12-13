/**
 * FinApp — entity visibility resolution for family sharing.
 * A user sees their own entities plus entities shared to them directly or
 * to the whole family (shared_with IS NULL). Ported from the former backend
 * service; the share rules are unchanged (a share only counts while its
 * owner_id still owns the account, and the most permissive grant wins).
 */
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { schema } from "../../db/schema.ts";

type ShareRow = typeof schema.entityShares.$inferSelect;

async function sharesForUser(userId: number): Promise<ShareRow[]> {
  return db
    .select()
    .from(schema.entityShares)
    .where(
      and(
        eq(schema.entityShares.entityType, "account"),
        or(eq(schema.entityShares.sharedWith, userId), isNull(schema.entityShares.sharedWith)),
      ),
    );
}

/** The most permissive applicable grant wins ('edit' beats 'view'). */
function bestPermission(shares: ShareRow[], accountId: number, ownerId: number): string | null {
  const applicable = shares.filter((s) => s.entityId === accountId && s.ownerId === ownerId);
  if (applicable.some((s) => s.permission === "edit")) return "edit";
  if (applicable.length > 0) return applicable[0]?.permission ?? null;
  return null;
}

export async function visibleAccountIds(userId: number): Promise<number[]> {
  const own = await db
    .select({ id: schema.accounts.id })
    .from(schema.accounts)
    .where(eq(schema.accounts.userId, userId));
  const shares = await sharesForUser(userId);
  const ids = new Set(own.map((r) => r.id));
  if (shares.length > 0) {
    const candidates = await db
      .select({ id: schema.accounts.id, userId: schema.accounts.userId })
      .from(schema.accounts)
      .where(
        inArray(
          schema.accounts.id,
          shares.map((s) => s.entityId),
        ),
      );
    // A stale grant whose owner no longer owns the account exposes nothing.
    for (const acc of candidates) {
      if (shares.some((s) => s.entityId === acc.id && s.ownerId === acc.userId)) {
        ids.add(acc.id);
      }
    }
  }
  return [...ids];
}

/** Accounts (not owned by the user) the user may WRITE to. */
export async function editableSharedAccountIds(userId: number): Promise<number[]> {
  const shares = (await sharesForUser(userId)).filter(
    (s) => s.permission === "edit" && s.ownerId !== userId,
  );
  if (shares.length === 0) return [];
  const rows = await db
    .select({ id: schema.accounts.id, userId: schema.accounts.userId })
    .from(schema.accounts)
    .where(
      inArray(
        schema.accounts.id,
        shares.map((s) => s.entityId),
      ),
    );
  return rows
    .filter((a) => shares.some((s) => s.entityId === a.id && s.ownerId === a.userId))
    .map((a) => a.id);
}

async function accountAccess(
  userId: number,
  accountId: number,
): Promise<{ id: number; ownerId: number; currency: string; type: string; access: string } | null> {
  const rows = await db
    .select()
    .from(schema.accounts)
    .where(eq(schema.accounts.id, accountId))
    .limit(1);
  const acc = rows[0];
  if (!acc) return null;
  if (acc.userId === userId) {
    return {
      id: acc.id,
      ownerId: acc.userId,
      currency: acc.currency,
      type: acc.type,
      access: "own",
    };
  }
  const shares = await sharesForUser(userId);
  const permission = bestPermission(shares, acc.id, acc.userId);
  return {
    id: acc.id,
    ownerId: acc.userId,
    currency: acc.currency,
    type: acc.type,
    access: permission ?? "none",
  };
}

/**
 * Resolve one account for a write operation. Returns the account (with
 * owner_id) when the user may create transactions on it, else null.
 */
export async function accountForWrite(userId: number, accountId: number) {
  const acc = await accountAccess(userId, accountId);
  if (!acc || acc.access === "none" || acc.access === "view") return null;
  return acc;
}

/** Read access check for one account (any permission). */
export async function accountForRead(userId: number, accountId: number) {
  const acc = await accountAccess(userId, accountId);
  if (!acc || acc.access === "none") return null;
  return acc;
}

/**
 * Can the user modify an existing transaction row? They can when they own it
 * or when its account is shared with them with edit permission.
 */
export async function canModifyTransaction(
  userId: number,
  tx: { userId: number; accountId: number },
): Promise<boolean> {
  if (tx.userId === userId) return true;
  const shares = await sharesForUser(userId);
  return shares.some(
    (s) => s.entityId === tx.accountId && s.ownerId === tx.userId && s.permission === "edit",
  );
}
