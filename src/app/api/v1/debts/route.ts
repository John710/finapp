import Decimal from "decimal.js";
import { asc, eq, inArray } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, jsonError, resolveUser, storageNow, toSnakeKeys } from "@/lib/auth-session";
import { insertReturning } from "@/lib/db/helpers";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { errorBody } from "@/lib/i18n-server";
import { loadRates } from "@/lib/server/currency";
import { convertForAccount, paidInDebtCurrency } from "@/lib/server/debt-payments";
import { bookDebtCreation } from "@/lib/server/debts";
import { accountForWrite, visibleAccountIds } from "@/lib/server/visibility";

/**
 * GET /api/v1/debts — visible debts (own + shared) with converted
 * paid_amount/remaining and their installment schedules. The account name
 * is only returned for accounts the caller can see.
 */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;

  const [visible, rates] = await Promise.all([visibleAccountIds(userId), loadRates()]);

  const own = await db
    .select({
      debt: schema.debts,
      accountName: schema.accounts.name,
      ownerDisplayUsername: schema.users.displayUsername,
      ownerUsername: schema.users.username,
    })
    .from(schema.debts)
    .leftJoin(schema.accounts, eq(schema.accounts.id, schema.debts.accountId))
    .innerJoin(schema.users, eq(schema.users.id, schema.debts.userId))
    .where(eq(schema.debts.userId, userId));

  const shares = await db
    .select({
      debt: schema.debts,
      accountName: schema.accounts.name,
      ownerDisplayUsername: schema.users.displayUsername,
      ownerUsername: schema.users.username,
    })
    .from(schema.entityShares)
    .innerJoin(schema.debts, eq(schema.debts.id, schema.entityShares.entityId))
    .leftJoin(schema.accounts, eq(schema.accounts.id, schema.debts.accountId))
    .innerJoin(schema.users, eq(schema.users.id, schema.debts.userId))
    .where(eq(schema.entityShares.entityType, "debt"));

  const sharedAnywhere = await db
    .select({ entityId: schema.entityShares.entityId })
    .from(schema.entityShares)
    .where(eq(schema.entityShares.entityType, "debt"));

  const myShares = await db
    .select()
    .from(schema.entityShares)
    .where(eq(schema.entityShares.entityType, "debt"));

  const byId = new Map<
    number,
    typeof schema.debts.$inferSelect & {
      account_name: string | null;
      owner_login: string | null;
      is_shared: boolean;
    }
  >();
  for (const row of own) {
    byId.set(row.debt.id, {
      ...row.debt,
      account_name: row.accountName,
      owner_login: null,
      is_shared: sharedAnywhere.some((s) => s.entityId === row.debt.id),
    });
  }
  for (const row of shares) {
    const grant = myShares.find(
      (s) =>
        s.entityId === row.debt.id &&
        s.ownerId === row.debt.userId &&
        (s.sharedWith === userId || s.sharedWith === null),
    );
    if (!grant || byId.has(row.debt.id)) continue;
    byId.set(row.debt.id, {
      ...row.debt,
      account_name: visible.includes(row.debt.accountId ?? -1) ? row.accountName : null,
      owner_login: row.ownerUsername ?? row.ownerDisplayUsername,
      is_shared: false,
    });
  }

  const debts = [...byId.values()].sort((a, b) => {
    const da = a.dueDate ? String(a.dueDate) : null;
    const dbd = b.dueDate ? String(b.dueDate) : null;
    if (da === null && dbd === null) return 0;
    if (da === null) return 1;
    if (dbd === null) return -1;
    return da.localeCompare(dbd);
  });
  if (debts.length === 0) return NextResponse.json([]);

  const debtIds = debts.map((d) => d.id);
  const [payments, installments] = await Promise.all([
    db.select().from(schema.debtPayments).where(inArray(schema.debtPayments.debtId, debtIds)),
    db
      .select()
      .from(schema.debtInstallments)
      .where(inArray(schema.debtInstallments.debtId, debtIds))
      .orderBy(asc(schema.debtInstallments.debtId), asc(schema.debtInstallments.position)),
  ]);

  const paymentsByDebt = new Map<number, typeof payments>();
  for (const p of payments) {
    const list = paymentsByDebt.get(p.debtId) ?? [];
    list.push(p);
    paymentsByDebt.set(p.debtId, list);
  }
  const installmentsByDebt = new Map<number, Record<string, unknown>[]>();
  for (const row of installments) {
    const list = installmentsByDebt.get(row.debtId) ?? [];
    list.push({
      id: row.id,
      debt_id: row.debtId,
      user_id: row.userId,
      position: row.position,
      due_date: row.dueDate,
      amount: row.amount,
      status: row.status,
      paid_on: row.paidOn,
      note: row.note,
    });
    installmentsByDebt.set(row.debtId, list);
  }

  return NextResponse.json(
    debts.map((d) => {
      const debtCurrency = d.currency || "USD";
      const paid = paidInDebtCurrency(
        paymentsByDebt.get(d.id) ?? [],
        debtCurrency,
        rates,
        (p, pCurrency) => {
          console.warn(
            `Debt payment conversion failed: ${pCurrency} -> ${debtCurrency} for payment ${p.id}`,
          );
        },
      );
      return {
        ...(toSnakeKeys(d) as Record<string, unknown>),
        account_name: d.account_name,
        owner_login: d.owner_login,
        is_shared: d.is_shared,
        paid_amount: paid.toNumber(),
        remaining: new Decimal(d.amount).minus(paid).toNumber(),
        installments: installmentsByDebt.get(d.id) ?? [],
      };
    }),
  );
}

interface CreateDebtBody {
  name?: string;
  counterparty?: string;
  amount?: number;
  currency?: string;
  type?: string;
  due_date?: string;
  description?: string;
  account_id?: number | null;
}

/** POST /api/v1/debts — creates a debt and books it on the account when given. */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const body = (await request.json().catch(() => ({}))) as CreateDebtBody;
  const debtCurrency = body.currency || "USD";

  let account: Awaited<ReturnType<typeof accountForWrite>> = null;
  let txAmount: Decimal | null = null;
  if (body.account_id) {
    account = await accountForWrite(userId, body.account_id);
    if (!account) return jsonError("errors.account_not_found", lang, 404);
    const rates = await loadRates();
    txAmount = convertForAccount(body.amount as number, debtCurrency, account.currency, rates);
    if (txAmount === null) {
      return NextResponse.json(
        errorBody(
          "errors.exchange_rate_missing",
          { from: debtCurrency, to: account.currency },
          lang,
        ),
        { status: 400 },
      );
    }
  }

  const created = await insertReturning(
    schema.debts,
    {
      userId,
      name: body.name as string,
      counterparty: body.counterparty as string,
      amount: String(body.amount),
      currency: debtCurrency,
      type: body.type as string,
      dueDate: body.due_date || null,
      description: body.description || null,
      accountId: body.account_id || null,
      createdAt: storageNow(),
      updatedAt: storageNow(),
    },
    schema.debts.id,
  );

  if (account && txAmount) {
    await bookDebtCreation({
      debt: created,
      account: { id: account.id, ownerId: account.ownerId },
      amount: txAmount,
      userId,
    });
  }

  return NextResponse.json(toSnakeKeys(created), { status: 201 });
}
