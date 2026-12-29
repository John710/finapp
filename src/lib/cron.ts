/**
 * FinApp — the background jobs (formerly the Fastify cron plugin), started
 * once from instrumentation.ts. Every job catches its own errors; the
 * recurring booking runs per user, and notifications go out only after the
 * writes landed.
 */
import Decimal from "decimal.js";
import { and, eq, gt, gte, isNotNull, lt, lte, ne, notExists } from "drizzle-orm";
import cron from "node-cron";
import { db } from "../db/index.ts";
import { schema } from "../db/schema.ts";
import { t } from "./i18n-server.ts";
import { loadInstallmentOccurrences } from "./server/debt-payments";
import { notify } from "./server/notify.ts";
import { loadOccurrenceFlags, serverTodayText } from "./server/recurring-rules";
import { bookDueRules } from "./server/recurring-run";
import { shiftDays } from "./server/recurring-schedule.ts";
import { getUserLang } from "./session.ts";

const jobs: ReturnType<typeof cron.schedule>[] = [];

// numeric(24,12) text without the padding zeros, in plain notation: a float
// detour printed 0.00000001 BTC as "1e-8" and cut 15+ significant digits.
export function amountText(amount: string | number): string {
  try {
    return new Decimal(amount).toFixed();
  } catch {
    return String(amount);
  }
}

function todayText(): string {
  return serverTodayText();
}

/** Registers all jobs once (instrumentation guard against double-start). */
export function scheduleJobs(): void {
  if (jobs.length > 0) return;

  const schedule = (expression: string, task: () => Promise<void>) => {
    let running = false;
    const job = cron.schedule(expression, async () => {
      if (running) {
        console.warn(`Cron job ${expression} is still running, skipping overlap`);
        return;
      }
      running = true;
      try {
        await task();
      } catch (err) {
        console.error(err);
      } finally {
        running = false;
      }
    });
    jobs.push(job);
  };

  // Every hour — recurring transactions. Each rule is processed on its own;
  // a rule that fell behind catches up immediately (bounded by the planner's
  // catch-up cap), and a failure on one rule never stops the user's others.
  schedule("0 * * * *", async () => {
    console.info("Running recurring transactions check");
    const users = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .orderBy(schema.users.id);
    const today = todayText();
    for (const user of users) {
      try {
        const lang = await getUserLang(user.id);
        const events = await bookDueRules(user.id, console, today);
        for (const event of events) {
          try {
            const rule = event.rule as {
              id?: number;
              note?: string | null;
              type?: string;
              amount?: string | number;
              currency?: string;
            };
            if (event.kind === "created") {
              const count = event.createdCount ?? 1;
              const params = {
                name: rule.note || rule.type || "",
                amount: amountText(rule.amount as string),
                currency: rule.currency as string,
              };
              const message = t(
                count > 1
                  ? "notifications.recurring_created_multi_body"
                  : "notifications.recurring_created_body",
                count > 1 ? { ...params, count } : params,
                lang,
              );
              await notify(user.id, {
                type: "recurring_created",
                title: t("notifications.recurring_created", {}, lang),
                message,
                data: { entity_id: rule.id, url: "/transactions" },
                channels: ["bell", "push", "shoutrrr"],
              });
            } else {
              await notify(user.id, {
                type: "recurring_finished",
                title: t("notifications.recurring_finished", {}, lang),
                message: t(
                  "notifications.recurring_finished_body",
                  { name: rule.note || rule.type || "" },
                  lang,
                ),
                data: { entity_id: rule.id, url: "/recurring" },
                channels: ["bell", "push", "shoutrrr"],
              });
            }
          } catch (notifErr) {
            console.warn(notifErr, "Recurring notification failed");
          }
        }
      } catch (err) {
        console.error(err, `Recurring transactions check failed for user ${user.id}`);
      }
    }
  });

  // Daily at 08:00 — upcoming payment reminders for rules that ask for them.
  schedule("0 8 * * *", async () => {
    console.info("Running recurring due date check");
    const today = todayText();
    const rules = await db
      .select()
      .from(schema.recurringRules)
      .where(
        and(
          eq(schema.recurringRules.isActive, true),
          gt(schema.recurringRules.notifyDaysBefore, 0),
        ),
      );
    for (const rule of rules) {
      if (!rule.nextDate) continue;
      if (String(rule.nextDate) !== shiftDays(today, rule.notifyDaysBefore ?? 0)) continue;
      const lang = await getUserLang(rule.userId);
      await notify(rule.userId, {
        type: "recurring_due_soon",
        title: t("notifications.recurring_due_soon", {}, lang),
        message: t(
          "notifications.recurring_due_soon_body",
          {
            name: rule.note || rule.type,
            amount: amountText(rule.amount),
            currency: rule.currency,
            date: String(rule.nextDate),
          },
          lang,
        ),
        data: { entity_id: rule.id, url: "/recurring" },
        channels: ["bell", "push", "shoutrrr"],
        dedupeKey: `recurring_due_soon:${rule.id}`,
      });
    }
  });

  // Daily at 09:30 — occurrences the ledger still does not have.
  schedule("30 9 * * *", async () => {
    console.info("Running recurring overdue check");
    const today = todayText();
    const rules = await db
      .select()
      .from(schema.recurringRules)
      .where(
        and(eq(schema.recurringRules.isActive, true), lt(schema.recurringRules.nextDate, today)),
      );
    const { paid, skipped } = await loadOccurrenceFlags(rules.map((r) => r.id));
    for (const rule of rules) {
      if (!rule.nextDate) continue;
      const nextDate = String(rule.nextDate);
      if (paid.get(rule.id)?.has(nextDate)) continue;
      if (skipped.get(rule.id)?.has(nextDate)) continue;
      const lang = await getUserLang(rule.userId);
      await notify(rule.userId, {
        type: "recurring_overdue",
        title: t("notifications.recurring_overdue", {}, lang),
        message: t(
          "notifications.recurring_overdue_body",
          {
            name: rule.note || rule.type,
            amount: amountText(rule.amount),
            currency: rule.currency,
            date: nextDate,
          },
          lang,
        ),
        data: { entity_id: rule.id, url: "/recurring" },
        channels: ["bell", "push", "shoutrrr"],
        dedupeKey: `recurring_overdue:${rule.id}`,
      });
    }
  });

  // Daily at 09:00 — debt due date check.
  schedule("0 9 * * *", async () => {
    console.info("Running debt due date check");
    const today = todayText();
    const limit = shiftDays(today, 3);
    const { debts: debtTable, debtInstallments } = schema;
    const owners = await db
      .selectDistinct({ userId: debtTable.userId })
      .from(debtTable)
      .innerJoin(debtInstallments, eq(debtInstallments.debtId, debtTable.id))
      .where(and(gte(debtInstallments.dueDate, today), lte(debtInstallments.dueDate, limit)));
    for (const { userId } of owners) {
      const lang = await getUserLang(userId);
      for (const payment of await loadInstallmentOccurrences(userId, today, limit)) {
        if (
          payment.kind !== "debt_installment" ||
          payment.user_id !== userId ||
          payment.debt_type !== "borrow" ||
          payment.installment_id === undefined ||
          payment.amount === undefined ||
          !payment.currency ||
          payment.paid ||
          payment.skipped
        )
          continue;
        await notify(userId, {
          type: "debt_due_soon",
          title: t("notifications.debt_due_soon", {}, lang),
          message: t(
            "notifications.installment_due_soon_body",
            {
              name: payment.name ?? "",
              amount: amountText(payment.amount),
              currency: payment.currency,
              date: payment.date,
            },
            lang,
          ),
          data: { entity_id: payment.debt_id, url: "/debts" },
          channels: ["bell", "push", "shoutrrr"],
          dedupeKey: `installment_due_soon:${payment.installment_id}:${payment.date}`,
        });
      }
    }
    const debts = await db
      .select()
      .from(debtTable)
      .where(
        and(
          ne(debtTable.status, "paid"),
          isNotNull(debtTable.dueDate),
          lte(debtTable.dueDate, limit),
          notExists(
            db
              .select({ id: debtInstallments.id })
              .from(debtInstallments)
              .where(eq(debtInstallments.debtId, debtTable.id)),
          ),
        ),
      );
    for (const debt of debts) {
      const lang = await getUserLang(debt.userId);
      await notify(debt.userId, {
        type: "debt_due_soon",
        title: t("notifications.debt_due_soon", {}, lang),
        message: t(
          "notifications.debt_due_soon_body",
          { name: debt.name, date: String(debt.dueDate) },
          lang,
        ),
        data: { entity_id: debt.id, url: "/debts" },
        channels: ["bell", "push", "shoutrrr"],
        dedupeKey: `debt_due_soon:${debt.id}`,
      });
    }
  });

  // Daily at 04:00 — refresh exchange rates (the rate table is shared, so
  // the job prices every user's crypto tickers; the CoinGecko key is taken
  // from the first user that configured one).
  schedule("0 4 * * *", async () => {
    console.info("Auto-updating exchange rates (daily)");
    try {
      const { updateExchangeRates } = await import("./server/currencies.ts");
      const userRows = await db
        .select({ id: schema.users.id, key: schema.users.coingeckoApiKey })
        .from(schema.users)
        .orderBy(schema.users.id);
      const firstWithKey = userRows.find((u) => u.key);
      await updateExchangeRates(firstWithKey?.id ?? userRows[0]?.id ?? null, {
        allUsers: true,
      });
      console.info("Exchange rates auto-updated");
    } catch (err) {
      console.error(err, "Exchange rates auto-update failed");
    }
  });

  // Daily cleanup of old exchange rates (keep last 30 days).
  schedule("30 3 * * *", async () => {
    console.info("Cleaning up old exchange rates");
    const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 19)
      .replace("T", " ");
    await db.delete(schema.exchangeRates).where(lt(schema.exchangeRates.updatedAt, cutoff));
  });
}
