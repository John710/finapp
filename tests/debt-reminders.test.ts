import assert from "node:assert/strict";
import { it } from "node:test";
import cron from "node-cron";
import { migrateTestDb } from "./helpers.ts";

it("notifies for the unpaid installment rather than the parent debt deadline", async (t) => {
  await migrateTestDb();
  const { db, schema } = await import("../src/db/index.ts");
  const { serverTodayText } = await import("../src/lib/server/recurring-rules.ts");
  const { shiftDays } = await import("../src/lib/server/recurring-schedule.ts");
  const { scheduleJobs } = await import("../src/lib/cron.ts");
  const [user] = await db
    .insert(schema.users)
    .values({
      name: "Fixture",
      username: "debt_fixture",
      email: "fixture@example.invalid",
      language: "en",
    })
    .returning();
  const today = serverTodayText();
  const due = shiftDays(today, 3);
  const [debt] = await db
    .insert(schema.debts)
    .values({
      userId: user.id,
      name: "Fixture debt",
      counterparty: "Fixture",
      amount: "300",
      currency: "USD",
      type: "borrow",
      dueDate: due,
    })
    .returning();
  await db.insert(schema.debtInstallments).values([
    { userId: user.id, debtId: debt.id, position: 1, dueDate: due, amount: "100" },
    {
      userId: user.id,
      debtId: debt.id,
      position: 2,
      dueDate: today,
      amount: "200",
      status: "paid",
    },
    {
      userId: user.id,
      debtId: debt.id,
      position: 3,
      dueDate: shiftDays(today, 1),
      amount: "150",
      status: "skipped",
    },
  ]);
  let check: (() => Promise<void>) | undefined;
  t.mock.method(cron, "schedule", (expression: string, callback: () => Promise<void>) => {
    if (expression === "0 9 * * *") check = callback;
    return {};
  });
  scheduleJobs();
  assert.ok(check);
  await check();
  await check();
  const notices = await db.select().from(schema.notifications);
  assert.equal(notices.length, 1);
  assert.match(notices[0].message, /100 USD/);
  assert.match(notices[0].activeDedupeKey ?? "", /^installment_due_soon:/);
});
