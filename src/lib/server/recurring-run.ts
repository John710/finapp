/**
 * FinApp — writing the occurrences a recurring rule owes. Ported from the
 * former backend service: sequential writes instead of one DB transaction
 * (the app is a single instance), the plan still comes from the pure
 * schedule math, and the unique (recurring_rule_id, date) index is honored
 * by an existence check before each insert.
 */
import Decimal from "decimal.js";
import { and, asc, eq } from "drizzle-orm";
import { insertReturning } from "../../db/helpers.ts";
import { db } from "../../db/index.ts";
import { schema } from "../../db/schema.ts";
import { storageNow, toSnakeKeys } from "../auth-session.ts";
import { planRuleRun, type RawRule } from "./recurring-schedule.ts";

type RuleRow = typeof schema.recurringRules.$inferSelect;

function signedAmount(amount: string | number, type: string): string {
  return new Decimal(amount).times(type === "income" ? 1 : -1).toString();
}

async function adjustBalance(accountId: number, ownerId: number, delta: string): Promise<void> {
  const rows = await db
    .select({ balance: schema.accounts.balance })
    .from(schema.accounts)
    .where(and(eq(schema.accounts.id, accountId), eq(schema.accounts.userId, ownerId)))
    .limit(1);
  const balance = new Decimal(rows[0]?.balance ?? 0).plus(delta);
  await db
    .update(schema.accounts)
    .set({ balance: balance.toFixed() })
    .where(and(eq(schema.accounts.id, accountId), eq(schema.accounts.userId, ownerId)));
}

function toRawRule(row: RuleRow): RawRule {
  return toSnakeKeys(row) as RawRule;
}

/**
 * Write the occurrences a rule owes up to `today`. Returns what it did:
 * created dates, conflicted dates (already in the ledger), rewound dates
 * (past the catch-up limit) and the resulting cursor state.
 */
export async function generateOccurrences(
  ruleRow: RuleRow,
  today: string,
  options: { limit?: number } = {},
) {
  const rule = toRawRule(ruleRow);
  const [paidRows, skipRows] = await Promise.all([
    db
      .select({ date: schema.transactions.date })
      .from(schema.transactions)
      .where(eq(schema.transactions.recurringRuleId, ruleRow.id)),
    db
      .select({ date: schema.recurringExceptions.occurrenceDate })
      .from(schema.recurringExceptions)
      .where(
        and(
          eq(schema.recurringExceptions.ruleId, ruleRow.id),
          eq(schema.recurringExceptions.kind, "skipped"),
        ),
      ),
  ]);
  const plan = planRuleRun(rule, today, {
    paid: new Set(paidRows.map((r) => String(r.date).slice(0, 10))),
    skipped: new Set(skipRows.map((r) => String(r.date).slice(0, 10))),
    ...(options.limit === undefined ? {} : { limit: options.limit }),
  });

  const created: string[] = [];
  const conflicted: string[] = [];
  for (const date of plan.toCreate) {
    const existing = await db
      .select({ id: schema.transactions.id })
      .from(schema.transactions)
      .where(
        and(
          eq(schema.transactions.recurringRuleId, ruleRow.id),
          eq(schema.transactions.date, date),
        ),
      )
      .limit(1);
    if (existing.length > 0) {
      conflicted.push(date);
      continue;
    }
    await insertReturning(
      schema.transactions,
      {
        userId: ruleRow.userId,
        accountId: ruleRow.accountId,
        categoryId: ruleRow.categoryId,
        amount: String(ruleRow.amount),
        type: ruleRow.type,
        date,
        note: ruleRow.note,
        recurringRuleId: ruleRow.id,
        createdAt: storageNow(),
        updatedAt: storageNow(),
      },
      schema.transactions.id,
    );
    created.push(date);
    await adjustBalance(
      ruleRow.accountId,
      ruleRow.userId,
      signedAmount(ruleRow.amount, ruleRow.type),
    );
  }
  for (const date of plan.rewound) {
    await db.insert(schema.recurringHistory).values({
      ruleId: ruleRow.id,
      userId: ruleRow.userId,
      eventType: "skipped",
      oldValue: null,
      newValue: { date, reason: "catch_up_limit" },
      effectiveDate: date,
      createdAt: storageNow(),
    });
  }

  const cursorMoved = plan.nextDate !== ruleRow.nextDate;
  if (created.length > 0 || plan.rewound.length > 0 || plan.finished || cursorMoved) {
    const current = await db
      .select({ occurrencesPaid: schema.recurringRules.occurrencesPaid })
      .from(schema.recurringRules)
      .where(eq(schema.recurringRules.id, ruleRow.id))
      .limit(1);
    await db
      .update(schema.recurringRules)
      .set({
        nextDate: plan.nextDate ?? ruleRow.nextDate,
        occurrencesPaid: (current[0]?.occurrencesPaid ?? 0) + created.length,
        lastRunDate: plan.lastDate ?? ruleRow.lastRunDate,
        isActive: !plan.finished,
        updatedAt: storageNow(),
      })
      .where(eq(schema.recurringRules.id, ruleRow.id));
  }
  if (plan.finished) {
    await db.insert(schema.recurringHistory).values({
      ruleId: ruleRow.id,
      userId: ruleRow.userId,
      eventType: "ended",
      oldValue: { is_active: true },
      newValue: { is_active: false, last_date: plan.lastDate },
      effectiveDate: plan.lastDate,
      createdAt: storageNow(),
    });
  }

  return {
    created,
    createdCount: created.length,
    conflicted,
    rewound: plan.rewound,
    nextDate: plan.nextDate,
    lastDate: plan.lastDate,
    finished: plan.finished,
  };
}

export interface RecurringEvent {
  kind: "created" | "finished";
  rule: ReturnType<typeof toSnakeKeys> & Record<string, unknown>;
  createdCount?: number;
}

/**
 * Book every rule of one user that is due. Returns the events the caller
 * should notify about once all writes landed. A rule that fails or owes
 * nothing is set aside for the rest of the run so it can neither spin the
 * loop nor stop the user's other rules.
 */
export async function bookDueRules(
  userId: number,
  log: {
    info: (...args: unknown[]) => void;
    warn: (...args: unknown[]) => void;
    error: (...args: unknown[]) => void;
  },
  today: string,
): Promise<RecurringEvent[]> {
  const events: RecurringEvent[] = [];
  const setAside = new Set<number>();
  for (;;) {
    const rules = await db
      .select()
      .from(schema.recurringRules)
      .where(
        and(eq(schema.recurringRules.isActive, true), eq(schema.recurringRules.userId, userId)),
      )
      .orderBy(asc(schema.recurringRules.nextDate), asc(schema.recurringRules.id));
    const rule = rules.find(
      (r) => !setAside.has(r.id) && r.nextDate !== null && String(r.nextDate) <= today,
    );
    if (!rule) break;
    try {
      const outcome = await generateOccurrences(rule, today);
      const advanced =
        outcome.createdCount > 0 ||
        outcome.rewound.length > 0 ||
        outcome.finished ||
        outcome.nextDate !== rule.nextDate;
      if (!advanced) {
        setAside.add(rule.id);
        log.warn(
          `Recurring rule ${rule.id} is due but owed nothing up to ${today}; leaving it for the next run`,
        );
      }
      if (outcome.createdCount > 0) {
        events.push({
          kind: "created",
          rule: toSnakeKeys(rule) as Record<string, unknown>,
          createdCount: outcome.createdCount,
        });
        log.info(
          `Created ${outcome.createdCount} recurring transaction(s) for rule ${rule.id} user ${userId}`,
        );
      }
      if (outcome.finished) {
        events.push({ kind: "finished", rule: toSnakeKeys(rule) as Record<string, unknown> });
      }
      if (outcome.rewound.length > 0) {
        log.warn(
          `Rewound ${outcome.rewound.length} overdue occurrence(s) for rule ${rule.id} past the catch-up limit`,
        );
      }
    } catch (err) {
      setAside.add(rule.id);
      log.error(
        err,
        `Recurring rule ${rule.id} of user ${userId} failed; continuing with the next rule`,
      );
    }
  }
  return events;
}
