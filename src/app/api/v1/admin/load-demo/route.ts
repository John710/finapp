import Decimal from "decimal.js";
import { eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, jsonError, resolveUser, storageNow } from "@/lib/auth-session";
import { insertReturning } from "@/lib/db/helpers";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { convertAmountDecimal, loadRates } from "@/lib/server/currency";
import { serverTodayText } from "@/lib/server/recurring-rules";
import { shiftDays, shiftMonth } from "@/lib/server/recurring-schedule";

/** A random demo amount in [min, min + spread) as a numeric string. */
function randomAmount(min: string | number, spread: string | number, places = 2): string {
  return new Decimal(String(Math.random()))
    .times(spread)
    .plus(min)
    .toDecimalPlaces(places, Decimal.ROUND_DOWN)
    .toFixed(places);
}

// Serialises concurrent demo loads within this instance: two parallel
// requests must not both pass the "no data yet" check and double-insert.
let loadInFlight: Promise<void> | null = null;
async function withLoadLock<T>(fn: () => Promise<T>): Promise<T> {
  while (loadInFlight) {
    try {
      await loadInFlight;
    } catch {
      // The previous attempt failed; this one re-checks from scratch.
    }
  }
  let release: () => void = () => {};
  loadInFlight = new Promise<void>((resolve) => {
    release = resolve;
  });
  try {
    return await fn();
  } finally {
    loadInFlight = null;
    release();
  }
}

/** POST /api/v1/admin/load-demo — seeds a month of demo data for the caller. */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);

  return withLoadLock(async () => {
    const existing = await db
      .select({ id: schema.accounts.id })
      .from(schema.accounts)
      .where(eq(schema.accounts.userId, userId))
      .limit(1);
    if (existing.length > 0) {
      return jsonError("errors.demodata_exists", lang, 400);
    }

    const isAdmin = resolved.user.role === "admin";
    const today = serverTodayText();
    const currentMonth = today.slice(0, 7);
    const dayInMonth = (monthOffset: number, day: number) =>
      `${shiftMonth(currentMonth, monthOffset)}-${String(day).padStart(2, "0")}`;

    const accountDefs = [
      {
        name: "Main Card",
        type: "card",
        currency: "USD",
        balance: "1250.50",
        color: "#3b82f6",
        icon: "creditCard",
        sortOrder: 1,
        targetAmount: null as string | null,
      },
      {
        name: "Cash",
        type: "cash",
        currency: "USD",
        balance: "150.00",
        color: "#10b981",
        icon: "banknote",
        sortOrder: 2,
        targetAmount: null,
      },
      {
        name: "Savings Account",
        type: "goal",
        currency: "USD",
        balance: "5000.00",
        color: "#f59e0b",
        icon: "piggyBank",
        sortOrder: 3,
        targetAmount: "15000",
      },
      {
        name: "BTC Wallet",
        type: "crypto",
        currency: "BTC",
        balance: "0.05",
        color: "#f7931a",
        icon: "bitcoin",
        sortOrder: 4,
        targetAmount: null,
      },
      {
        name: "ETH Wallet",
        type: "crypto",
        currency: "ETH",
        balance: "0.5",
        color: "#627eea",
        icon: "ethereum",
        sortOrder: 5,
        targetAmount: null,
      },
    ];
    const accountIds: number[] = [];
    const accountMap = new Map<number, (typeof accountDefs)[number]>();
    for (const acc of accountDefs) {
      const created = await insertReturning(
        schema.accounts,
        {
          userId,
          name: acc.name,
          type: acc.type,
          currency: acc.currency,
          balance: acc.balance,
          color: acc.color,
          icon: acc.icon,
          targetAmount: acc.targetAmount,
          sortOrder: acc.sortOrder,
          createdAt: storageNow(),
          updatedAt: storageNow(),
        },
        schema.accounts.id,
      );
      accountIds.push(created.id);
      accountMap.set(created.id, acc);
    }

    const rates = await loadRates();

    const categoryDefs = [
      { name: "Salary", type: "income", color: "#10b981", icon: "wallet" },
      { name: "Freelance", type: "income", color: "#059669", icon: "briefcase" },
      { name: "Food", type: "expense", color: "#f43f5e", icon: "utensils" },
      { name: "Transport", type: "expense", color: "#f59e0b", icon: "car" },
      { name: "Entertainment", type: "expense", color: "#8b5cf6", icon: "gamepad2" },
      { name: "Utilities", type: "expense", color: "#3b82f6", icon: "home" },
      { name: "Clothes", type: "expense", color: "#ec4899", icon: "tshirt" },
      { name: "Health", type: "expense", color: "#14b8a6", icon: "heartPulse" },
      { name: "Subscriptions", type: "expense", color: "#6366f1", icon: "creditCard" },
    ];
    // Categories and tags are global: only an admin may create them. An
    // existing one with the same name is reused; a missing one is created
    // for an admin and left out (null) for anyone else.
    const categoryIds: (number | null)[] = [];
    const allCategories = await db.select().from(schema.categories);
    for (const cat of categoryDefs) {
      const found = allCategories.find(
        (c) => c.name.toLowerCase() === cat.name.toLowerCase() && c.type === cat.type,
      );
      if (found) {
        categoryIds.push(found.id);
      } else if (isAdmin) {
        const created = await insertReturning(
          schema.categories,
          {
            name: cat.name,
            type: cat.type,
            color: cat.color,
            icon: cat.icon,
            createdAt: storageNow(),
          },
          schema.categories.id,
        );
        categoryIds.push(created.id);
      } else {
        categoryIds.push(null);
      }
    }

    const tagDefs = [
      { name: "Essential", color: "#ef4444" },
      { name: "Desired", color: "#f59e0b" },
      { name: "Investment", color: "#10b981" },
      { name: "Gift", color: "#8b5cf6" },
    ];
    const tagIds: number[] = [];
    const allTags = await db.select().from(schema.tags);
    for (const tag of tagDefs) {
      const found = allTags.find((t) => t.name.toLowerCase() === tag.name.toLowerCase());
      if (found) {
        tagIds.push(found.id);
      } else if (isAdmin) {
        const created = await insertReturning(
          schema.tags,
          { name: tag.name, color: tag.color, createdAt: storageNow() },
          schema.tags.id,
        );
        tagIds.push(created.id);
      }
    }

    const balances = new Map(
      accountIds.map((id, i) => [id, new Decimal(accountDefs[i]?.balance ?? "0")]),
    );
    async function createTransaction(
      txData: {
        account_id: number;
        category_id: number | null;
        amount: string;
        type: string;
        date: string;
        note: string | null;
        transfer_to_account_id?: number | null;
      },
      pairId: number | null = null,
    ): Promise<number> {
      const created = await insertReturning(
        schema.transactions,
        {
          userId,
          accountId: txData.account_id,
          categoryId: txData.category_id,
          amount: txData.amount,
          type: txData.type,
          date: txData.date,
          note: txData.note,
          transferToAccountId: txData.transfer_to_account_id ?? null,
          transferPairId: pairId,
          createdAt: storageNow(),
          updatedAt: storageNow(),
        },
        schema.transactions.id,
      );
      const sign = txData.type === "income" ? 1 : -1;
      balances.set(
        txData.account_id,
        (balances.get(txData.account_id) ?? new Decimal(0)).plus(
          new Decimal(txData.amount).times(sign),
        ),
      );
      return created.id;
    }

    const transactionIds: number[] = [];
    const expenseRanges: [number, number][] = [
      [10, 50],
      [5, 25],
      [20, 100],
      [50, 150],
      [30, 200],
      [20, 80],
      [10, 30],
    ];
    const expenseNotes = [
      "Grocery shopping",
      "Taxi",
      "Movies",
      "Coffee",
      "Utilities payment",
      "New shirt",
      "Pharmacy",
    ];

    for (let i = 30; i >= 0; i--) {
      const dateStr = shiftDays(today, -i);
      const dayOfMonth = Number(dateStr.slice(8, 10));

      if (dayOfMonth === 1 || dayOfMonth === 15) {
        transactionIds.push(
          await createTransaction({
            account_id: accountIds[0] as number,
            category_id: categoryIds[0] ?? null,
            amount: randomAmount(2500, 300),
            type: "income",
            date: dateStr,
            note: "Salary",
          }),
        );
      }
      if (dayOfMonth === 10) {
        transactionIds.push(
          await createTransaction({
            account_id: accountIds[0] as number,
            category_id: categoryIds[1] ?? null,
            amount: randomAmount(500, 200),
            type: "income",
            date: dateStr,
            note: "Freelance project",
          }),
        );
      }

      const expenseCount = Math.floor(Math.random() * 3) + 1;
      for (let j = 0; j < expenseCount; j++) {
        const catIndex = 2 + Math.floor(Math.random() * 7);
        const [min, spread] = expenseRanges[catIndex - 2] as [number, number];
        transactionIds.push(
          await createTransaction({
            account_id: Math.random() > 0.7 ? (accountIds[1] as number) : (accountIds[0] as number),
            category_id: categoryIds[catIndex] ?? null,
            amount: randomAmount(min, spread),
            type: "expense",
            date: dateStr,
            note: expenseNotes[Math.floor(Math.random() * 7)] as string,
          }),
        );
      }

      if (Math.random() > 0.85) {
        const amount = randomAmount(100, 300);
        const txId = await createTransaction({
          account_id: accountIds[0] as number,
          category_id: null,
          amount,
          type: "transfer",
          date: dateStr,
          note: "Transfer to savings",
          transfer_to_account_id: accountIds[2] as number,
        });
        transactionIds.push(txId);
        const pairedTxId = await createTransaction(
          {
            account_id: accountIds[2] as number,
            category_id: null,
            amount,
            type: "income",
            date: dateStr,
            note: null,
            transfer_to_account_id: accountIds[0] as number,
          },
          txId,
        );
        transactionIds.push(pairedTxId);
        await db
          .update(schema.transactions)
          .set({ transferPairId: pairedTxId })
          .where(eq(schema.transactions.id, txId));
      }

      if (Math.random() > 0.9) {
        const cryptoAccountId =
          Math.random() > 0.5 ? (accountIds[3] as number) : (accountIds[4] as number);
        const cryptoAccount = accountMap.get(cryptoAccountId);
        const usdAmount = randomAmount(100, 500);
        let cryptoAmount = usdAmount;
        if (cryptoAccount && cryptoAccount.currency !== "USD") {
          const converted = convertAmountDecimal(usdAmount, "USD", cryptoAccount.currency, rates);
          if (converted !== null) {
            cryptoAmount = converted.toDecimalPlaces(12).toFixed();
          }
        }
        const txId = await createTransaction({
          account_id: accountIds[0] as number,
          category_id: null,
          amount: usdAmount,
          type: "transfer",
          date: dateStr,
          note: "Buy crypto",
          transfer_to_account_id: cryptoAccountId,
        });
        transactionIds.push(txId);
        const pairedTxId = await createTransaction(
          {
            account_id: cryptoAccountId,
            category_id: null,
            amount: cryptoAmount,
            type: "income",
            date: dateStr,
            note: null,
            transfer_to_account_id: accountIds[0] as number,
          },
          txId,
        );
        transactionIds.push(pairedTxId);
        await db
          .update(schema.transactions)
          .set({ transferPairId: pairedTxId })
          .where(eq(schema.transactions.id, txId));
      }

      if (Math.random() > 0.92) {
        transactionIds.push(
          await createTransaction({
            account_id: accountIds[2] as number,
            category_id: null,
            amount: randomAmount(200, 300),
            type: "income",
            date: dateStr,
            note: "Deposit to savings",
          }),
        );
      }
      if (Math.random() > 0.96) {
        transactionIds.push(
          await createTransaction({
            account_id: accountIds[2] as number,
            category_id: categoryIds[2] ?? null,
            amount: randomAmount(50, 150),
            type: "expense",
            date: dateStr,
            note: "Withdrawal for grocery",
          }),
        );
      }
      if (Math.random() > 0.95) {
        const cryptoAccountId =
          Math.random() > 0.5 ? (accountIds[3] as number) : (accountIds[4] as number);
        const cryptoAccount = accountMap.get(cryptoAccountId);
        const rewardAmount =
          cryptoAccount?.currency === "BTC"
            ? randomAmount("0.0001", "0.001", 8)
            : randomAmount("0.001", "0.01", 8);
        transactionIds.push(
          await createTransaction({
            account_id: cryptoAccountId,
            category_id: categoryIds[1] ?? null,
            amount: rewardAmount,
            type: "income",
            date: dateStr,
            note: "Staking rewards",
          }),
        );
      }
    }

    // Apply the accumulated balances once (the old code updated per row).
    for (const [accountId, balance] of balances) {
      await db
        .update(schema.accounts)
        .set({ balance: balance.toFixed() })
        .where(eq(schema.accounts.id, accountId));
    }

    for (const txId of transactionIds) {
      if (Math.random() > 0.5) {
        const numTags = Math.floor(Math.random() * 2) + 1;
        const selectedTags = [...tagIds].sort(() => Math.random() - 0.5).slice(0, numTags);
        for (const tagId of selectedTags) {
          await db.insert(schema.transactionTags).values({ transactionId: txId, tagId });
        }
      }
    }

    for (const [categoryId, amount] of [
      [categoryIds[2], 600],
      [categoryIds[4], 200],
      [categoryIds[5], 250],
    ] as const) {
      if (categoryId === null || categoryId === undefined) continue;
      await db.insert(schema.budgets).values({
        userId,
        categoryId,
        amount: String(amount),
        currency: "USD",
        period: "month",
        startDate: today,
        createdAt: storageNow(),
      });
    }

    await db.insert(schema.debts).values({
      userId,
      name: "Loan to friend",
      counterparty: "John Doe",
      amount: "300",
      currency: "USD",
      type: "lend",
      dueDate: dayInMonth(1, 15),
      description: "Borrowed until payday",
      status: "active",
      accountId: accountIds[0] as number,
      createdAt: storageNow(),
      updatedAt: storageNow(),
    });
    await db.insert(schema.debts).values({
      userId,
      name: "Phone Loan",
      counterparty: "Bank of America",
      amount: "1200",
      currency: "USD",
      type: "borrow",
      dueDate: dayInMonth(6, 1),
      description: "12-month installment",
      status: "active",
      accountId: accountIds[0] as number,
      createdAt: storageNow(),
      updatedAt: storageNow(),
    });

    const recurringDefs = [
      { category: categoryIds[5], amount: "150", type: "expense", day: 5, note: "Utility bills" },
      {
        category: categoryIds[8],
        amount: "15",
        type: "expense",
        day: 10,
        note: "Netflix subscription",
      },
      { category: categoryIds[0], amount: "2500", type: "income", day: 15, note: "Salary" },
    ];
    for (const def of recurringDefs) {
      await db.insert(schema.recurringRules).values({
        userId,
        accountId: accountIds[0] as number,
        categoryId: def.category ?? null,
        amount: def.amount,
        currency: "USD",
        type: def.type,
        frequency: "monthly",
        nextDate: dayInMonth(1, def.day),
        note: def.note,
        isActive: true,
        createdAt: storageNow(),
        updatedAt: storageNow(),
      });
    }

    return NextResponse.json({ success: true, message: "Demo data loaded successfully" });
  });
}
