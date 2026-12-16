import { and, eq, isNull, or, sql } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { insertReturning } from "@/db/helpers";
import { db } from "@/db/index";
import { schema } from "@/db/schema";
import { getUserLang, jsonError, resolveUser, storageNow, toSnakeKeys } from "@/lib/auth-session";
import { errorBody } from "@/lib/i18n-server";
import { isUniqueViolation } from "@/lib/sql-errors";

type AccountRow = typeof schema.accounts.$inferSelect;

/** Serialises sort_order computation per (user, type) within this instance. */
const createChains = new Map<string, Promise<unknown>>();
async function withCreateLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const previous = createChains.get(key);
  let release: () => void = () => {};
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  createChains.set(
    key,
    (previous ?? Promise.resolve()).then(() => current),
  );
  try {
    await previous?.catch(() => {});
    return await fn();
  } finally {
    release();
  }
}

/**
 * GET /api/v1/accounts — own accounts plus accounts shared with the caller
 * (or with the whole family). An account carrying both a family-wide and a
 * personal grant is listed once, with the most permissive grant.
 */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;

  const own = await db
    .select({
      account: schema.accounts,
      ownerDisplayUsername: schema.users.displayUsername,
      ownerUsername: schema.users.username,
    })
    .from(schema.accounts)
    .innerJoin(schema.users, eq(schema.users.id, schema.accounts.userId))
    .where(eq(schema.accounts.userId, userId));

  const shares = await db
    .select({
      account: schema.accounts,
      ownerDisplayUsername: schema.users.displayUsername,
      ownerUsername: schema.users.username,
      permission: schema.entityShares.permission,
    })
    .from(schema.entityShares)
    .innerJoin(schema.accounts, eq(schema.accounts.id, schema.entityShares.entityId))
    .innerJoin(schema.users, eq(schema.users.id, schema.accounts.userId))
    .where(
      and(
        eq(schema.entityShares.entityType, "account"),
        eq(schema.entityShares.ownerId, schema.accounts.userId),
        or(eq(schema.entityShares.sharedWith, userId), isNull(schema.entityShares.sharedWith)),
      ),
    );

  const sharedAnywhere = await db
    .select({ entityId: schema.entityShares.entityId })
    .from(schema.entityShares)
    .where(
      and(eq(schema.entityShares.entityType, "account"), eq(schema.entityShares.ownerId, userId)),
    );
  const sharedOwnIds = new Set(sharedAnywhere.map((s) => s.entityId));

  const byId = new Map<
    number,
    AccountRow & { owner_login: string | null; is_shared: boolean; access: string }
  >();
  for (const row of own) {
    byId.set(row.account.id, {
      ...row.account,
      owner_login: null,
      is_shared: sharedOwnIds.has(row.account.id),
      access: "owner",
    });
  }
  for (const row of shares) {
    const existing = byId.get(row.account.id);
    const access = row.permission;
    if (existing) {
      if (existing.access !== "edit" && access === "edit") existing.access = "edit";
      continue;
    }
    byId.set(row.account.id, {
      ...row.account,
      owner_login: row.ownerUsername ?? row.ownerDisplayUsername,
      is_shared: false,
      access,
    });
  }

  const accounts = [...byId.values()].sort((a, b) => {
    if (a.isArchived !== b.isArchived) return a.isArchived ? 1 : -1;
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return String(b.createdAt).localeCompare(String(a.createdAt));
  });
  return NextResponse.json(toSnakeKeys(accounts));
}

interface CreateBody {
  name?: string;
  type?: string;
  currency?: string;
  target_amount?: number;
  balance?: number;
  color?: string | null;
  icon?: string | null;
}

const ACCOUNT_TYPES = new Set(["card", "cash", "crypto", "other", "goal"]);

/** POST /api/v1/accounts — creates an account with the next sort position in its type. */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const body = (await request.json().catch(() => ({}))) as CreateBody;

  if (!body.name || !body.type || !ACCOUNT_TYPES.has(body.type) || !body.currency) {
    return jsonError("errors.invalid_request", lang, 400);
  }

  try {
    const created = await withCreateLock(`${userId}:${body.type}`, async () => {
      const maxima = await db
        .select({ max: sql<number>`max(${schema.accounts.sortOrder})` })
        .from(schema.accounts)
        .where(
          and(eq(schema.accounts.type, body.type as string), eq(schema.accounts.userId, userId)),
        );
      const sortOrder = (Number(maxima[0]?.max) || 0) + 1;
      return insertReturning(
        schema.accounts,
        {
          userId,
          name: body.name as string,
          type: body.type as string,
          currency: body.currency as string,
          balance: String(body.balance ?? 0),
          color: body.color ?? null,
          icon: body.icon ?? null,
          targetAmount: String(body.target_amount ?? 0),
          sortOrder,
          updatedAt: storageNow(),
        },
        schema.accounts.id,
      );
    });
    return NextResponse.json(toSnakeKeys(created), { status: 201 });
  } catch (err) {
    if (isUniqueViolation(err)) {
      return NextResponse.json(errorBody("errors.duplicate", {}, lang), { status: 409 });
    }
    throw err;
  }
}
