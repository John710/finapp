/**
 * FinApp — debt payments: booking money on accounts, the automatic 'paid'
 * status and the payment↔transaction pairing. Ported from the former
 * backend service; the pairing rule (same account and created_at, a
 * 'debt_payment:' note) is preserved by stamping both rows explicitly.
 */
import Decimal from "decimal.js";
import { and, asc, eq, gte, inArray, isNull, or } from "drizzle-orm";
import { insertReturning } from "../../db/helpers.ts";
import { db } from "../../db/index.ts";
import { schema } from "../../db/schema.ts";
import { getUserLang, storageNow } from "../auth-session.ts";
import { t } from "../i18n-server.ts";
import { convertAmountDecimal, type ExchangeRate } from "./currency.ts";
import { currencyDigits, projectInstallments } from "./debt-schedule.ts";
import { notify } from "./notify.ts";
import { accountForWrite } from "./visibility.ts";

export type DebtRow = typeof schema.debts.$inferSelect;
export type DebtPaymentRow = typeof schema.debtPayments.$inferSelect;

interface PaymentLike {
  id?: number;
  amount: string | number;
  currency?: string | null;
}

/**
 * Sum of a debt's payments in the debt's own currency, as an exact Decimal.
 * A payment without a usable rate counts at its raw amount (onMissingRate is
 * told about it) so a missing rate never makes a debt look unpaid.
 */
export function paidInDebtCurrency(
  payments: PaymentLike[],
  debtCurrency: string,
  rates: ExchangeRate[],
  onMissingRate?: (p: PaymentLike, pCurrency: string) => void,
): Decimal {
  let paid = new Decimal(0);
  for (const p of payments) {
    const paymentCurrency = p.currency || debtCurrency;
    const converted = convertAmountDecimal(p.amount, paymentCurrency, debtCurrency, rates);
    if (converted === null) {
      onMissingRate?.(p, paymentCurrency);
      paid = paid.plus(new Decimal(p.amount));
    } else {
      paid = paid.plus(converted);
    }
  }
  return paid;
}

// Whether payments worth `paid` (already in the debt's currency) settle a debt
// of `amount`. A payment converted from another currency can leave dust
// (…99.999999999999 of 100), so a shortfall of up to half a minor unit of the
// debt's currency (0.005 USD, 0.5 JPY) — what rounds away at the currency's
// precision — counts as paid.
export function debtCovered(paid: Decimal, amount: string | number, currency: string): boolean {
  const halfUnit = new Decimal(10).pow(-currencyDigits(currency || "USD")).div(2);
  return new Decimal(amount).minus(paid).lte(halfUnit);
}

// What is still owed on a debt; never negative (overpayment means settled).
export function remainingOnDebt(amount: string | number, paid: Decimal): Decimal {
  const remaining = new Decimal(amount).minus(paid);
  return remaining.isNegative() ? new Decimal(0) : remaining;
}

// Amount of a debt booking in the target account's currency, exact. null when
// no rate links the two currencies — the caller answers 400 instead of booking
// the raw number in the wrong currency (100 USD must never become 100 BTC).
export function convertForAccount(
  amount: string | number | Decimal,
  fromCurrency: string,
  accountCurrency: string,
  rates: ExchangeRate[],
): Decimal | null {
  if (!fromCurrency || !accountCurrency || fromCurrency === accountCurrency) {
    return new Decimal(amount);
  }
  return convertAmountDecimal(amount, fromCurrency, accountCurrency, rates);
}

// Creating a debt books money the other way round from paying it back: lending
// is an expense now and an income when repaid; borrowing the opposite.
export const bookingType = (debtType: string): string =>
  debtType === "borrow" ? "income" : "expense";
export const paymentType = (debtType: string): string =>
  debtType === "borrow" ? "expense" : "income";
export const signOf = (txType: string): number => (txType === "income" ? 1 : -1);

export interface DebtAccess {
  debt: DebtRow;
  access: "edit" | "view" | "none";
}

/**
 * The debt with the caller's access to it ('edit' for the owner, else the
 * most permissive share, else 'none'). No row lock in the portable port:
 * writers are serialised by the single instance instead of FOR UPDATE.
 */
export async function getDebtWithAccess(
  userId: number,
  debtId: number,
): Promise<DebtAccess | null> {
  const rows = await db.select().from(schema.debts).where(eq(schema.debts.id, debtId)).limit(1);
  const debt = rows[0];
  if (!debt) return null;
  if (debt.userId === userId) return { debt, access: "edit" };
  const shares = await db
    .select({ permission: schema.entityShares.permission })
    .from(schema.entityShares)
    .where(
      and(
        eq(schema.entityShares.entityType, "debt"),
        eq(schema.entityShares.entityId, debtId),
        eq(schema.entityShares.ownerId, debt.userId),
        or(eq(schema.entityShares.sharedWith, userId), isNull(schema.entityShares.sharedWith)),
      ),
    );
  if (shares.some((s) => s.permission === "edit")) return { debt, access: "edit" };
  if (shares.length > 0) return { debt, access: "view" };
  return { debt, access: "none" };
}

export async function getDebtCategoryId(txType: string, userId: number): Promise<number> {
  const lang = await getUserLang(userId);
  const catName = t("debts.title", {}, lang);
  // Category names older versions persisted in both languages, plus the plain
  // 'Title' placeholder from before the key existed. These are legacy values
  // already stored in users' databases — matched here for reuse, not UI text.
  const legacyNames =
    txType === "income"
      ? ["Debts (income)", "Долги (доход)", "Title"]
      : ["Debts (expense)", "Долги (расход)", "Title"];
  for (const name of [catName, ...legacyNames]) {
    const rows = await db
      .select({ id: schema.categories.id })
      .from(schema.categories)
      .where(and(eq(schema.categories.name, name), eq(schema.categories.type, txType)))
      .limit(1);
    if (rows[0]) return rows[0].id;
  }
  const created = await insertReturning(
    schema.categories,
    { name: catName, type: txType, color: "#64748b", icon: "tag" },
    schema.categories.id,
  );
  return created.id;
}

export interface RecordPaymentArgs {
  debt: DebtRow;
  userId: number;
  amount: number | string;
  currency?: string | null;
  note?: string | null;
  accountId?: number | null;
  installmentId?: number | null;
  rates: ExchangeRate[];
  log?: { warn: (...args: unknown[]) => void };
}

/**
 * Records one payment on a debt the caller holds edit access to:
 *  - the debt_payments row, stored under the debt's owner (created_by = payer);
 *  - with an account, the transaction on it and its balance effect, in the
 *    account's currency;
 *  - the debt's automatic 'paid' status once the payments cover it.
 * Returns { payment, transaction, fullyPaid }, or { error, params } with an
 * errors.* key ('account_not_found' → 404, 'exchange_rate_missing' → 400).
 * Notifications are the caller's, after the write (notifyDebtPaid).
 *
 * The transaction is paired with the payment by an explicit shared
 * created_at stamp (both rows carry it) — findPaymentTransactions() pairs
 * them on that, the way the creation booking is paired with its debt.
 */
export async function recordDebtPayment(args: RecordPaymentArgs) {
  const {
    debt,
    userId,
    amount,
    currency,
    note,
    accountId,
    installmentId = null,
    rates,
    log,
  } = args;
  const debtCurrency = debt.currency || "USD";
  const paymentCurrency = currency || debtCurrency;
  const value = new Decimal(amount);

  let account: Awaited<ReturnType<typeof accountForWrite>> = null;
  let txAmount: Decimal | null = null;
  if (accountId) {
    account = await accountForWrite(userId, accountId);
    if (!account) return { error: "account_not_found" as const };
    txAmount = convertForAccount(value, paymentCurrency, account.currency, rates);
    if (txAmount === null) {
      return {
        error: "exchange_rate_missing" as const,
        params: { from: paymentCurrency, to: account.currency },
      };
    }
  }

  const stamp = storageNow();
  const payment = await insertReturning(
    schema.debtPayments,
    {
      userId: debt.userId,
      debtId: debt.id,
      amount: value.toFixed(),
      currency: paymentCurrency,
      note: note ?? null,
      accountId: accountId ?? null,
      createdBy: userId,
      installmentId,
      createdAt: stamp,
    },
    schema.debtPayments.id,
  );

  let transaction: typeof schema.transactions.$inferSelect | null = null;
  if (account && txAmount) {
    const txType = paymentType(debt.type);
    const categoryId = await getDebtCategoryId(txType, userId);
    transaction = await insertReturning(
      schema.transactions,
      {
        userId: account.ownerId,
        accountId: account.id,
        categoryId,
        amount: txAmount.toFixed(),
        type: txType,
        date: stamp.slice(0, 10),
        note: `debt_payment:${debt.name}`,
        createdBy: userId,
        createdAt: stamp,
        updatedAt: stamp,
      },
      schema.transactions.id,
    );
    await db
      .update(schema.accounts)
      .set({
        balance: new Decimal(await accountBalance(account.id, account.ownerId))
          .plus(txAmount.times(signOf(txType)))
          .toFixed(),
      })
      .where(eq(schema.accounts.id, account.id));
  }

  const payments = await db
    .select({ amount: schema.debtPayments.amount, currency: schema.debtPayments.currency })
    .from(schema.debtPayments)
    .where(eq(schema.debtPayments.debtId, debt.id));
  const paid = paidInDebtCurrency(payments, debtCurrency, rates, (_p, pCurrency) => {
    log?.warn(`Debt payment conversion failed on full-paid check: ${pCurrency} -> ${debtCurrency}`);
  });
  let fullyPaid = false;
  if (debtCovered(paid, debt.amount, debtCurrency)) {
    // auto_paid marks a status the payments set, which undoing a payment may
    // take back; a debt the owner had already closed by hand stays theirs.
    await db
      .update(schema.debts)
      .set({ status: "paid", autoPaid: debt.autoPaid || debt.status !== "paid" })
      .where(eq(schema.debts.id, debt.id));
    fullyPaid = true;
  }
  return { payment, transaction, fullyPaid };
}

async function accountBalance(accountId: number, ownerId: number): Promise<string> {
  const rows = await db
    .select({ balance: schema.accounts.balance })
    .from(schema.accounts)
    .where(and(eq(schema.accounts.id, accountId), eq(schema.accounts.userId, ownerId)))
    .limit(1);
  return rows[0]?.balance ?? "0";
}

// Bell, push and Shoutrrr to the debt's owner. Network I/O: only ever call it
// after the write has landed.
export async function notifyDebtPaid(debt: DebtRow): Promise<void> {
  try {
    const lang = await getUserLang(debt.userId);
    await notify(debt.userId, {
      type: "debt_paid",
      title: t("notifications.debt_paid", {}, lang),
      message: t("notifications.debt_paid_body", { name: debt.name }, lang),
      data: { entity_id: debt.id, url: "/debts" },
      channels: ["bell", "push", "shoutrrr"],
    });
  } catch (err) {
    console.warn(err, "Debt paid notification failed");
  }
}

/**
 * The transactions recorded with the given payments, one per payment at
 * most: same account and created_at as the payment, a 'debt_payment:' note
 * (by prefix — the debt may have been renamed since). `untouched` is false
 * once the transactions route rewrote the row (it bumps updated_at), split
 * it or a receipt was attached to it (deleting the row would cascade the
 * attachments); such rows are the user's now and are never reversed
 * automatically.
 */
export async function findPaymentTransactions(
  paymentIds: number[],
): Promise<Map<number, typeof schema.transactions.$inferSelect & { untouched: boolean }>> {
  const byPayment = new Map<
    number,
    typeof schema.transactions.$inferSelect & { untouched: boolean }
  >();
  if (paymentIds.length === 0) return byPayment;
  const payments = await db
    .select()
    .from(schema.debtPayments)
    .where(inArray(schema.debtPayments.id, paymentIds));
  for (const payment of payments) {
    if (!payment.accountId) continue;
    const candidates = await db
      .select()
      .from(schema.transactions)
      .where(
        and(
          eq(schema.transactions.accountId, payment.accountId),
          eq(schema.transactions.createdAt, payment.createdAt),
          isNull(schema.transactions.parentId),
        ),
      )
      .orderBy(asc(schema.transactions.id));
    const tx = candidates.find((c) => String(c.note ?? "").startsWith("debt_payment:"));
    if (!tx) continue;
    const attachments = await db
      .select({ id: schema.attachments.id })
      .from(schema.attachments)
      .where(eq(schema.attachments.transactionId, tx.id))
      .limit(1);
    byPayment.set(payment.id, {
      ...tx,
      untouched: tx.updatedAt === tx.createdAt && !tx.isSplit && attachments.length === 0,
    });
  }
  return byPayment;
}

// Deletes a debt transaction and takes its effect off its account's balance.
export async function reverseTransaction(
  tx: typeof schema.transactions.$inferSelect,
): Promise<void> {
  await db.delete(schema.transactions).where(eq(schema.transactions.id, tx.id));
  const balance = await accountBalance(tx.accountId, tx.userId);
  await db
    .update(schema.accounts)
    .set({
      balance: new Decimal(balance).minus(new Decimal(tx.amount).times(signOf(tx.type))).toFixed(),
    })
    .where(eq(schema.accounts.id, tx.accountId));
}

// Installment columns as the API returns them.
export function installmentView(
  row: typeof schema.debtInstallments.$inferSelect,
): Record<string, unknown> {
  return {
    id: row.id,
    debt_id: row.debtId,
    user_id: row.userId,
    position: row.position,
    due_date: row.dueDate,
    amount: row.amount,
    status: row.status,
    paid_on: row.paidOn,
    note: row.note,
  };
}

/**
 * Debts the user may see (own + shared to them), with is_owner and can_edit
 * (owner or an 'edit' share: may pay, skip and undo installments). Shared by
 * the calendar projection and the iCal feed so both read one scope.
 */
export async function loadVisibleDebts(userId: number) {
  const own = await db.select().from(schema.debts).where(eq(schema.debts.userId, userId));
  const shares = await db
    .select({
      entityId: schema.entityShares.entityId,
      permission: schema.entityShares.permission,
      ownerId: schema.entityShares.ownerId,
    })
    .from(schema.entityShares)
    .where(
      and(
        eq(schema.entityShares.entityType, "debt"),
        or(eq(schema.entityShares.sharedWith, userId), isNull(schema.entityShares.sharedWith)),
      ),
    );
  const sharedIds = [...new Set(shares.map((s) => s.entityId))];
  const shared =
    sharedIds.length > 0
      ? await db.select().from(schema.debts).where(inArray(schema.debts.id, sharedIds))
      : [];
  const byId = new Map<number, DebtRow & { is_owner: boolean; can_edit: boolean }>();
  for (const d of own) byId.set(d.id, { ...d, is_owner: true, can_edit: true });
  for (const d of shared) {
    const applicable = shares.filter((s) => s.entityId === d.id && s.ownerId === d.userId);
    if (applicable.length === 0 || byId.has(d.id)) continue;
    byId.set(d.id, {
      ...d,
      is_owner: false,
      can_edit: applicable.some((s) => s.permission === "edit"),
    });
  }
  return [...byId.values()].sort((a, b) => a.id - b.id);
}

/**
 * Installments of the given debts, by debt then position; optionally only
 * those due within [from, to].
 */
export async function loadDebtInstallments(
  debtIds: number[],
  range?: { from: string; to: string },
) {
  if (debtIds.length === 0) return [];
  const rows = await db
    .select()
    .from(schema.debtInstallments)
    .where(
      range
        ? and(
            inArray(schema.debtInstallments.debtId, debtIds),
            gte(schema.debtInstallments.dueDate, range.from),
          )
        : inArray(schema.debtInstallments.debtId, debtIds),
    )
    .orderBy(asc(schema.debtInstallments.debtId), asc(schema.debtInstallments.position));
  return range ? rows.filter((r) => String(r.dueDate) <= range.to) : rows;
}

/**
 * The debt half of the calendar: installment rows (kind 'debt_installment') of
 * the debts the user sees, within an already validated window
 * (resolveProjectionWindow). Paid-off debts are left out.
 */
export async function loadInstallmentOccurrences(userId: number, from: string, to: string) {
  const debts = (await loadVisibleDebts(userId)).filter((d) => d.status !== "paid");
  const installments = await loadDebtInstallments(
    debts.map((d) => d.id),
    { from, to },
  );
  return projectInstallments(
    debts.map((d) => ({
      id: d.id,
      user_id: d.userId,
      name: d.name,
      counterparty: d.counterparty,
      currency: d.currency,
      type: d.type,
      status: d.status,
      is_owner: d.is_owner,
      can_edit: d.can_edit,
    })),
    installments.map((i) => ({
      id: i.id,
      debt_id: i.debtId,
      due_date: String(i.dueDate),
      amount: i.amount,
      status: i.status,
    })),
    from,
    to,
  );
}
