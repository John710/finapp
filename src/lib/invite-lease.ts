/** Shared suite invitation leases: one token-bound consumer across requests and SQL dialects. */
import { randomUUID } from "node:crypto";
import {
  type Column,
  eq,
  gt,
  is,
  isNotNull,
  isNull,
  lte,
  or,
  type SQL,
  sql,
  and as sqlAnd,
  Table,
} from "drizzle-orm";
import { getTableConfig as mysqlConfig } from "drizzle-orm/mysql-core";
import { getTableConfig as pgConfig } from "drizzle-orm/pg-core";
import { getTableConfig as sqliteConfig } from "drizzle-orm/sqlite-core";
import { affectedRows } from "@/lib/db-result";

/** An empty predicate fails closed rather than authorizing an unscoped write. */
function and(...conditions: (SQL | undefined)[]): SQL {
  return sqlAnd(...conditions) ?? sql`false`;
}

export const INVITE_LEASE_MS = 120_000;
export type InviteClaim<Id extends string | number> = { id: Id; token: string };
export type InviteLeasePatch<UserId extends string | number> = {
  reservationToken: string | null;
  reservedUntil: number | null;
  consumedAt?: number | null;
  consumedBy?: UserId | null;
};

/** Adapters supply only schema names, timestamp encoding and a single conditional UPDATE. */
export function createInviteLease<Id extends string | number, UserId extends string | number>(
  adapter: {
    columns: {
      id: Column;
      consumedAt: Column;
      consumedBy: Column;
      expiresAt: Column;
      reservationToken: Column;
      reservedUntil: Column;
      revokedAt?: Column;
    };
    time: (milliseconds: number) => unknown;
    update: (patch: InviteLeasePatch<UserId>, where: SQL) => PromiseLike<unknown>;
  },
  clock: () => number = Date.now,
) {
  const c = adapter.columns;
  const pending = (now: number) =>
    and(
      isNull(c.consumedAt),
      or(isNull(c.expiresAt), gt(c.expiresAt, adapter.time(now))),
      c.revokedAt ? isNull(c.revokedAt) : undefined,
    );
  const owned = (claim: InviteClaim<Id>) =>
    and(eq(c.id, claim.id), eq(c.reservationToken, claim.token), isNull(c.consumedAt));

  const lifecycle = {
    async reserve(id: Id): Promise<InviteClaim<Id> | null> {
      const now = clock();
      const token = randomUUID();
      const result = await adapter.update(
        { reservationToken: token, reservedUntil: now + INVITE_LEASE_MS },
        and(
          eq(c.id, id),
          pending(now),
          or(
            isNull(c.reservationToken),
            isNull(c.reservedUntil),
            lte(c.reservedUntil, adapter.time(now)),
          ),
        ),
      );
      return affectedRows(result) > 0 ? { id, token } : null;
    },
    async commit(claim: InviteClaim<Id>, userId: UserId, retainGuard = false): Promise<boolean> {
      const now = clock();
      const result = await adapter.update(
        {
          reservationToken: retainGuard ? claim.token : null,
          reservedUntil: null,
          consumedAt: now,
          consumedBy: userId,
        },
        and(owned(claim), pending(now), gt(c.reservedUntil, adapter.time(now))),
      );
      return affectedRows(result) > 0;
    },
    async release(claim: InviteClaim<Id>): Promise<boolean> {
      return (
        affectedRows(
          await adapter.update({ reservationToken: null, reservedUntil: null }, owned(claim)),
        ) > 0
      );
    },
    async finalize(claim: InviteClaim<Id>, userId: UserId): Promise<boolean> {
      return (
        affectedRows(
          await adapter.update(
            { reservationToken: null, reservedUntil: null },
            and(
              eq(c.id, claim.id),
              eq(c.reservationToken, claim.token),
              eq(c.consumedBy, userId),
              isNotNull(c.consumedAt),
            ),
          ),
        ) > 0
      );
    },
    /** Undo only our fresh, credential-free account. Keep consumption closed throughout cleanup. */
    async rollbackCreated(
      claim: InviteClaim<Id>,
      userId: UserId,
      discard: () => Promise<boolean>,
    ): Promise<boolean> {
      const guard = and(
        eq(c.id, claim.id),
        eq(c.reservationToken, claim.token),
        isNotNull(c.consumedAt),
      );
      // Detach the FK while retaining consumption and its private token. No new
      // consumer can reserve between this write, the guarded DELETE and undo.
      const detached = await adapter.update(
        { reservationToken: claim.token, reservedUntil: null, consumedBy: null },
        and(guard, eq(c.consumedBy, userId)),
      );
      if (affectedRows(detached) === 0) return false;
      let discarded = false;
      try {
        discarded = await discard();
      } finally {
        if (!discarded) {
          // Failed or uncertain cleanup stays consumed, including database outages.
          await adapter.update(
            { reservationToken: claim.token, reservedUntil: null, consumedBy: userId },
            and(guard, isNull(c.consumedBy)),
          );
        }
      }
      if (!discarded) return false;
      return (
        affectedRows(
          await adapter.update(
            { reservationToken: null, reservedUntil: null, consumedAt: null, consumedBy: null },
            and(guard, isNull(c.consumedBy)),
          ),
        ) > 0
      );
    },
  };
  return lifecycle;
}

/** One atomic DELETE predicate: never cascade any persisted auth/domain/financial row. */
export function unreferencedUserWhere(
  userColumn: Column,
  userId: string | number,
  schema: Record<string, unknown>,
  dialect: "sqlite" | "pg" | "mysql",
): SQL {
  const conditions: SQL[] = [eq(userColumn, userId)];
  for (const table of Object.values(schema)) {
    if (!is(table, Table)) continue;
    const foreignKeys =
      dialect === "pg"
        ? pgConfig(table as never).foreignKeys
        : dialect === "mysql"
          ? mysqlConfig(table as never).foreignKeys
          : sqliteConfig(table as never).foreignKeys;
    for (const foreignKey of foreignKeys) {
      const reference = foreignKey.reference();
      reference.foreignColumns.forEach((column: Column, index: number) => {
        if (column === userColumn) {
          const child = reference.columns[index];
          if (!child) throw new Error("Incomplete user foreign-key metadata");
          conditions.push(
            sql`not exists (select 1 from ${child.table} where ${child} = ${userId})`,
          );
        }
      });
    }
  }
  return and(...conditions);
}

export type InviteCreation<Id extends string | number, UserId extends string | number> = {
  claim: InviteClaim<Id>;
  identity: string;
  userId?: UserId;
  committed?: boolean;
  rejected?: boolean;
};

/** Shared creation state machine. Only app-owned INSERT paths may create this private state. */
export function createInviteCreationGuard<
  Id extends string | number,
  UserId extends string | number,
>(
  lease: ReturnType<typeof createInviteLease<Id, UserId>>,
  adapter: {
    matchesIdentity: (userId: UserId, identity: string) => Promise<boolean>;
    hasAuthority: (userId: UserId) => Promise<boolean>;
    discard: (userId: UserId, identity: string) => Promise<boolean>;
  },
) {
  return {
    /** Fence before credential/session INSERTs; queued user.after hooks are too late. */
    async fence(state: InviteCreation<Id, UserId>, userId: UserId): Promise<boolean> {
      if (state.rejected) return false;
      if (state.userId !== undefined && state.userId !== userId) return false;
      if (!(await adapter.matchesIdentity(userId, state.identity))) return false;
      state.userId = userId;
      if (state.committed) return true;
      if (await lease.commit(state.claim, userId, true)) {
        state.committed = true;
        return true;
      }
      state.rejected = true;
      await adapter.discard(userId, state.identity);
      return false;
    },
    /** Credentials mean consumption survives later failures; otherwise attempt guarded undo. */
    async settle(state: InviteCreation<Id, UserId>): Promise<boolean> {
      const userId = state.userId;
      if (!state.rejected && state.committed && userId !== undefined) {
        if (await adapter.hasAuthority(userId)) {
          await lease.finalize(state.claim, userId);
          return true;
        }
        await lease.rollbackCreated(state.claim, userId, () =>
          adapter.discard(userId, state.identity),
        );
        state.rejected = true;
      } else {
        await lease.release(state.claim);
      }
      return false;
    },
  };
}
