/**
 * FinApp — notification preferences: pure resolution rules and the notify()
 * gate on a real temporary database.
 */
import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { eq } from "drizzle-orm";
import {
  isNotificationEnabled,
  parseNotificationPrefs,
  resolveNotificationPrefs,
} from "../src/lib/server/notify-types.ts";
import { migrateTestDb } from "./helpers.ts";

describe("parseNotificationPrefs", () => {
  it("defaults everything on for empty or unreadable storage", () => {
    assert.deepEqual(parseNotificationPrefs(null), {});
    assert.deepEqual(parseNotificationPrefs(""), {});
    assert.deepEqual(parseNotificationPrefs("not json"), {});
    assert.deepEqual(parseNotificationPrefs("[1,2]"), {});
  });

  it("keeps boolean switches only", () => {
    assert.deepEqual(parseNotificationPrefs('{"budget_warning":false,"x":1,"goal_reached":true}'), {
      budget_warning: false,
      goal_reached: true,
    });
  });
});

describe("isNotificationEnabled / resolveNotificationPrefs", () => {
  it("absent means on, explicit false means off", () => {
    assert.equal(isNotificationEnabled({}, "budget_warning"), true);
    assert.equal(isNotificationEnabled({ budget_warning: false }, "budget_warning"), false);
    assert.equal(isNotificationEnabled({ budget_warning: true }, "budget_warning"), true);
  });

  it("unknown types (like the test ping) always pass", () => {
    assert.equal(isNotificationEnabled({ test: false }, "test"), true);
  });

  it("resolves every known type to a concrete switch", () => {
    const resolved = resolveNotificationPrefs({ debt_paid: false });
    assert.equal(resolved.debt_paid, false);
    assert.equal(resolved.budget_warning, true);
    assert.equal(resolved.recurring_overdue, true);
  });
});

describe("notify() respects the switches", () => {
  let notify: typeof import("../src/lib/server/notify.ts").notify;
  let db: typeof import("../src/lib/db/index.ts").db;
  let schema: typeof import("../src/lib/db/schema.ts").schema;
  let userId: number;

  before(async () => {
    await migrateTestDb();
    notify = (await import("../src/lib/server/notify.ts")).notify;
    db = (await import("../src/lib/db/index.ts")).db;
    schema = (await import("../src/lib/db/schema.ts")).schema;
    const [user] = await db
      .insert(schema.users)
      .values({
        language: "en",
        baseCurrency: "USD",
        name: "PrefsTester",
        email: "prefs@finapp.invalid",
        username: "prefstester",
        displayUsername: "PrefsTester",
        notificationPrefs: JSON.stringify({ budget_warning: false }),
      })
      .returning({ id: schema.users.id });
    userId = user?.id as number;
  });

  it("drops a muted type on every channel", async () => {
    const result = await notify(userId, {
      type: "budget_warning",
      title: "Budget",
      message: "Almost there",
      channels: ["bell"],
    });
    assert.deepEqual(result, { bell: false, push: false, shoutrrr: false });
    const rows = await db
      .select()
      .from(schema.notifications)
      .where(eq(schema.notifications.userId, userId));
    assert.equal(rows.length, 0);
  });

  it("delivers an enabled type to the bell", async () => {
    const result = await notify(userId, {
      type: "budget_exceeded",
      title: "Budget",
      message: "Over",
      channels: ["bell"],
    });
    assert.equal(result.bell, true);
    const rows = await db
      .select()
      .from(schema.notifications)
      .where(eq(schema.notifications.userId, userId));
    assert.equal(rows.length, 1);
  });
});
