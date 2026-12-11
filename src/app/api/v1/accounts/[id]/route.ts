import Decimal from "decimal.js";
import { and, desc, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import {
  getUserLang,
  jsonError,
  parseIdParam,
  resolveUser,
  storageNow,
  toSnakeKeys,
} from "@/lib/auth-session";
import { deleteReturning, updateReturning } from "@/lib/db/helpers";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { errorBody } from "@/lib/i18n-server";

interface UpdateBody {
  name?: string;
  type?: string;
  currency?: string;
  balance?: number;
  color?: string | null;
  icon?: string | null;
  is_archived?: boolean;
  target_amount?: number;
}

/**
 * PUT /api/v1/accounts/:id — updates the sent fields only (omitted optional
 * fields keep their stored values instead of being overwritten with NULL).
 */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const id = parseIdParam((await params).id);
  if (id === null) return jsonError("errors.invalid_request", lang, 400);
  const body = (await request.json().catch(() => ({}))) as UpdateBody;

  const patch: Partial<typeof schema.accounts.$inferInsert> = {};
  if (body.name !== undefined) patch.name = body.name;
  if (body.type !== undefined) patch.type = body.type;
  if (body.currency !== undefined) patch.currency = body.currency;
  if (body.balance !== undefined) patch.balance = String(body.balance);
  if (body.color !== undefined) patch.color = body.color;
  if (body.icon !== undefined) patch.icon = body.icon;
  if (body.is_archived !== undefined) patch.isArchived = body.is_archived;
  if (body.target_amount !== undefined) patch.targetAmount = String(body.target_amount);
  if (Object.keys(patch).length === 0) {
    return NextResponse.json(errorBody("errors.no_fields_to_update", {}, lang), { status: 400 });
  }
  patch.updatedAt = storageNow();

  const updated = await updateReturning(
    schema.accounts,
    schema.accounts.id,
    id,
    patch,
    eq(schema.accounts.userId, userId),
  );
  if (!updated) {
    return jsonError("errors.account_not_found", lang, 404);
  }
  return NextResponse.json(toSnakeKeys(updated));
}

/**
 * DELETE /api/v1/accounts/:id — reverses every transfer leg touching this
 * account (paired legs by pair id, legacy legs by latest match), then
 * removes the account with its transactions and share grants.
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const accountId = parseIdParam((await params).id);
  if (accountId === null) return jsonError("errors.invalid_request", lang, 400);

  const account = await db
    .select({ id: schema.accounts.id })
    .from(schema.accounts)
    .where(and(eq(schema.accounts.id, accountId), eq(schema.accounts.userId, userId)))
    .limit(1);
  if (account.length === 0) {
    return jsonError("errors.account_not_found", lang, 404);
  }

  const adjustBalance = async (targetAccountId: number, delta: Decimal) => {
    const rows = await db
      .select({ balance: schema.accounts.balance })
      .from(schema.accounts)
      .where(and(eq(schema.accounts.id, targetAccountId), eq(schema.accounts.userId, userId)))
      .limit(1);
    const current = rows[0];
    if (!current) return;
    await db
      .update(schema.accounts)
      .set({ balance: new Decimal(current.balance).plus(delta).toFixed() })
      .where(eq(schema.accounts.id, targetAccountId));
  };

  // Transfers OUT credited other accounts (paired legs): take the credited
  // amount (the paired leg amount, in the TARGET currency) back.
  const pairedOut = await db
    .select({
      targetId: schema.transactions.transferToAccountId,
      pairId: schema.transactions.transferPairId,
    })
    .from(schema.transactions)
    .where(
      and(
        eq(schema.transactions.accountId, accountId),
        eq(schema.transactions.userId, userId),
        eq(schema.transactions.type, "transfer"),
      ),
    );
  const pairedTotals = new Map<number, Decimal>();
  for (const src of pairedOut) {
    if (!src.targetId || !src.pairId) continue;
    const legs = await db
      .select({ amount: schema.transactions.amount })
      .from(schema.transactions)
      .where(and(eq(schema.transactions.id, src.pairId), eq(schema.transactions.userId, userId)))
      .limit(1);
    const leg = legs[0];
    if (!leg) continue;
    pairedTotals.set(
      src.targetId,
      (pairedTotals.get(src.targetId) ?? new Decimal(0)).plus(leg.amount),
    );
  }
  for (const [targetId, total] of pairedTotals) {
    await adjustBalance(targetId, total.negated());
  }

  // Legacy outgoing transfers (pair id NULL): the latest matching income
  // leg wins, falling back to the source amount.
  const legacyOut = pairedOut.filter((s) => s.targetId && !s.pairId);
  if (legacyOut.length > 0) {
    const srcRows = await db
      .select()
      .from(schema.transactions)
      .where(
        and(
          eq(schema.transactions.accountId, accountId),
          eq(schema.transactions.userId, userId),
          eq(schema.transactions.type, "transfer"),
        ),
      );
    const legacyTotals = new Map<number, Decimal>();
    for (const src of srcRows) {
      if (!src.transferToAccountId || src.transferPairId) continue;
      const legs = await db
        .select({ amount: schema.transactions.amount })
        .from(schema.transactions)
        .where(
          and(
            eq(schema.transactions.type, "income"),
            eq(schema.transactions.accountId, src.transferToAccountId),
            eq(schema.transactions.transferToAccountId, src.accountId),
            eq(schema.transactions.userId, userId),
          ),
        )
        .orderBy(desc(schema.transactions.createdAt), desc(schema.transactions.id))
        .limit(1);
      const amount = legs[0]?.amount ?? src.amount;
      legacyTotals.set(
        src.transferToAccountId,
        (legacyTotals.get(src.transferToAccountId) ?? new Decimal(0)).plus(amount),
      );
    }
    for (const [targetId, total] of legacyTotals) {
      await adjustBalance(targetId, total.negated());
    }
  }

  // Transfers INTO this account deducted other accounts: give the money back.
  const inbound = await db
    .select({
      sourceId: schema.transactions.accountId,
      amount: schema.transactions.amount,
    })
    .from(schema.transactions)
    .where(
      and(
        eq(schema.transactions.transferToAccountId, accountId),
        eq(schema.transactions.type, "transfer"),
        eq(schema.transactions.userId, userId),
      ),
    );
  const inboundTotals = new Map<number, Decimal>();
  for (const row of inbound) {
    if (row.sourceId === accountId) continue;
    inboundTotals.set(
      row.sourceId,
      (inboundTotals.get(row.sourceId) ?? new Decimal(0)).plus(row.amount),
    );
  }
  for (const [sourceId, total] of inboundTotals) {
    await adjustBalance(sourceId, total);
  }

  await db
    .delete(schema.transactions)
    .where(
      and(eq(schema.transactions.userId, userId), eq(schema.transactions.accountId, accountId)),
    );
  await db
    .delete(schema.transactions)
    .where(
      and(
        eq(schema.transactions.userId, userId),
        eq(schema.transactions.transferToAccountId, accountId),
      ),
    );
  await db
    .delete(schema.entityShares)
    .where(
      and(
        eq(schema.entityShares.entityType, "account"),
        eq(schema.entityShares.entityId, accountId),
      ),
    );
  await deleteReturning(
    schema.accounts,
    schema.accounts.id,
    accountId,
    eq(schema.accounts.userId, userId),
  );
  return new NextResponse(null, { status: 204 });
}

/** PATCH is the same partial update; PUT stays for one release (as with recurring rules). */
export const PATCH = PUT;
