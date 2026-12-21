import { and, count, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { db } from "@/db/index";
import { schema } from "@/db/schema";
import { parseDate } from "@/lib/server/statement-amounts";
import { createTransaction } from "@/lib/server/transaction-create";
import { visibleAccountIds } from "@/lib/server/visibility";
import { getUserLang, jsonError, resolveUser, toSnakeKeys } from "@/lib/session";

/** GET /api/v1/transactions — filtered, paged list over the visible accounts. */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const q = request.nextUrl.searchParams;
  // The former schema validated these (400 on garbage), it did not clamp.
  const rawLimit = q.get("limit");
  let limit = 50;
  if (rawLimit !== null) {
    if (!/^\d+$/.test(rawLimit) || Number(rawLimit) < 1 || Number(rawLimit) > 200) {
      return jsonError("errors.invalid_request", lang, 400);
    }
    limit = Number(rawLimit);
  }
  const rawOffset = q.get("offset");
  let offset = 0;
  if (rawOffset !== null) {
    if (!/^\d+$/.test(rawOffset)) {
      return jsonError("errors.invalid_request", lang, 400);
    }
    offset = Number(rawOffset);
  }
  for (const key of ["from", "to"] as const) {
    const value = q.get(key);
    if (value !== null && parseDate(value, "YYYY-MM-DD") !== value) {
      return jsonError("errors.invalid_request", lang, 400);
    }
  }

  const visible = await visibleAccountIds(userId);
  const empty = NextResponse.json({ items: [], total: 0, limit, offset });
  if (visible.length === 0) return empty;

  const conditions = [inArray(schema.transactions.accountId, visible)];
  const accountId = q.get("account_id");
  if (accountId) {
    if (!visible.includes(Number(accountId))) return empty;
    conditions.push(eq(schema.transactions.accountId, Number(accountId)));
  }
  const categoryId = q.get("category_id");
  if (categoryId) conditions.push(eq(schema.transactions.categoryId, Number(categoryId)));
  const type = q.get("type");
  if (type) conditions.push(eq(schema.transactions.type, type));
  const from = q.get("from");
  if (from) conditions.push(gte(schema.transactions.date, from));
  const to = q.get("to");
  if (to) conditions.push(lte(schema.transactions.date, to));
  const search = q.get("search");
  if (search) {
    const escaped = search.replace(/[\\%_]/g, (m) => `\\${m}`).toLowerCase();
    conditions.push(sql`lower(${schema.transactions.note}) like ${`%${escaped}%`}`);
  }
  const tagId = q.get("tag_id");
  if (tagId) {
    const links = await db
      .select({ transactionId: schema.transactionTags.transactionId })
      .from(schema.transactionTags)
      .where(eq(schema.transactionTags.tagId, Number(tagId)));
    conditions.push(
      inArray(
        schema.transactions.id,
        links.map((l) => l.transactionId),
      ),
    );
  }
  const where = and(...conditions);

  const [countRows, rows] = await Promise.all([
    db.select({ value: count() }).from(schema.transactions).where(where),
    db
      .select({
        tx: schema.transactions,
        accountName: schema.accounts.name,
        accountCurrency: schema.accounts.currency,
        accountType: schema.accounts.type,
        categoryName: schema.categories.name,
        categoryIcon: schema.categories.icon,
        categoryColor: schema.categories.color,
        ownerDisplayUsername: schema.users.displayUsername,
        ownerUsername: schema.users.username,
      })
      .from(schema.transactions)
      .leftJoin(schema.accounts, eq(schema.accounts.id, schema.transactions.accountId))
      .leftJoin(schema.categories, eq(schema.categories.id, schema.transactions.categoryId))
      .leftJoin(schema.users, eq(schema.users.id, schema.transactions.userId))
      .where(where)
      .orderBy(
        desc(schema.transactions.date),
        sql`case when ${schema.transactions.parentId} is null then 0 else 1 end asc`,
        schema.transactions.parentId,
        desc(schema.transactions.createdAt),
      )
      .limit(limit)
      .offset(offset),
  ]);

  const transactionIds = rows.map((r) => r.tx.id);
  const tagsMap = new Map<number, { id: number; name: string; color: string | null }[]>();
  if (transactionIds.length > 0) {
    const tagRows = await db
      .select({
        transactionId: schema.transactionTags.transactionId,
        id: schema.tags.id,
        name: schema.tags.name,
        color: schema.tags.color,
      })
      .from(schema.transactionTags)
      .innerJoin(schema.tags, eq(schema.tags.id, schema.transactionTags.tagId))
      .where(inArray(schema.transactionTags.transactionId, transactionIds));
    for (const row of tagRows) {
      const list = tagsMap.get(row.transactionId) ?? [];
      list.push({ id: row.id, name: row.name, color: row.color });
      tagsMap.set(row.transactionId, list);
    }
  }

  return NextResponse.json({
    items: rows.map((r) => ({
      ...(toSnakeKeys(r.tx) as Record<string, unknown>),
      account_name: r.accountName,
      account_currency: r.accountCurrency,
      account_type: r.accountType,
      category_name: r.categoryName,
      category_icon: r.categoryIcon,
      category_color: r.categoryColor,
      owner_login: r.ownerUsername ?? r.ownerDisplayUsername,
      tags: tagsMap.get(r.tx.id) ?? [],
    })),
    total: Number(countRows[0]?.value ?? 0),
    limit,
    offset,
  });
}

/** POST /api/v1/transactions — create (with splits, transfers, rules, tags). */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  return createTransaction(resolved.user.userId, (await request.json().catch(() => ({}))) ?? {});
}
