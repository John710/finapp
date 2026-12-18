// @ts-nocheck -- ported from the JS vitest suite; typed coverage grows with new tests

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildSchedulePatch,
  dueOccurrence,
  frequencyToSchedule,
  initialNextDate,
  mergeOccurrences,
  monthlyEquivalent,
  nextOccurrenceAfter,
  nthOccurrence,
  occurrenceAllowed,
  occurrenceDates,
  planRuleRun,
  projectOccurrences,
  resolveProjectionWindow,
  statusOf,
  toLegacyFrequency,
} from "../src/lib/server/recurring-schedule.ts";

// All dates are 'YYYY-MM-DD' strings — the same shape the routes read with `::text`
// casts, so no process timezone can move a day.

function rule(overrides = {}) {
  return {
    interval_value: 1,
    interval_unit: "month",
    billing_anchor_day: null,
    start_date: "2026-01-31",
    end_date: null,
    cancellation_date: null,
    auto_renew: true,
    payment_limit: null,
    next_date: "2026-01-31",
    is_active: true,
    amount: "100.000000000000",
    currency: "USD",
    ...overrides,
  };
}

function weekday(dateStr) {
  return new Date(`${dateStr}T00:00:00Z`).getUTCDay();
}

describe("monthly anchor math", () => {
  it("keeps the anchor across short months instead of drifting", () => {
    assert.deepStrictEqual(
      occurrenceDates(rule({ start_date: "2026-01-31" }), "2026-01-01", "2026-04-30"),
      ["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"],
    );
  });

  it("clamps an anchor of 31 to the last day of short months", () => {
    const dates = occurrenceDates(
      rule({ start_date: "2026-01-31", interval_value: 2 }),
      "2026-01-01",
      "2026-12-31",
    );
    assert.deepStrictEqual(dates, [
      "2026-01-31",
      "2026-03-31",
      "2026-05-31",
      "2026-07-31",
      "2026-09-30",
      "2026-11-30",
    ]);
  });

  it("clamps an anchor of 30 to February without dragging later months back", () => {
    assert.deepStrictEqual(
      occurrenceDates(rule({ start_date: "2026-01-30" }), "2026-01-01", "2026-05-31"),
      ["2026-01-30", "2026-02-28", "2026-03-30", "2026-04-30", "2026-05-30"],
    );
  });

  it("takes the anchor day from the rule when it differs from the start date", () => {
    const dates = occurrenceDates(
      rule({ start_date: "2026-01-05", billing_anchor_day: 31 }),
      "2026-01-01",
      "2026-04-30",
    );
    assert.deepStrictEqual(dates, ["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"]);
  });
});

describe("other interval units", () => {
  it("keeps the weekday for every N weeks", () => {
    const dates = occurrenceDates(
      rule({ start_date: "2026-01-05", interval_unit: "week", interval_value: 5 }),
      "2026-01-01",
      "2026-03-31",
    );
    assert.deepStrictEqual(dates, ["2026-01-05", "2026-02-09", "2026-03-16"]);
    for (const date of dates) assert.strictEqual(weekday(date), 1);
  });

  it("steps plain days by the interval value", () => {
    const dates = occurrenceDates(
      rule({ start_date: "2026-01-05", interval_unit: "day", interval_value: 14 }),
      "2026-01-01",
      "2026-03-01",
    );
    assert.deepStrictEqual(dates, ["2026-01-05", "2026-01-19", "2026-02-02", "2026-02-16"]);
  });

  it("clamps Feb 29 in common years and returns to it in a leap year", () => {
    const dates = occurrenceDates(
      rule({ start_date: "2024-02-29", interval_unit: "year" }),
      "2024-01-01",
      "2028-12-31",
    );
    assert.deepStrictEqual(dates, [
      "2024-02-29",
      "2025-02-28",
      "2026-02-28",
      "2027-02-28",
      "2028-02-29",
    ]);
  });

  it("treats a Feb 29 monthly anchor as end-of-February outside leap years", () => {
    const dates = occurrenceDates(
      rule({ start_date: "2026-01-29", billing_anchor_day: 29 }),
      "2026-01-01",
      "2026-04-30",
    );
    assert.deepStrictEqual(dates, ["2026-01-29", "2026-02-28", "2026-03-29", "2026-04-29"]);
  });
});

describe("schedule boundaries", () => {
  it("emits nothing before the start date", () => {
    assert.deepStrictEqual(
      occurrenceDates(rule({ start_date: "2026-03-10" }), "2026-01-01", "2026-03-09"),
      [],
    );
    assert.deepStrictEqual(
      occurrenceDates(rule({ start_date: "2026-03-10" }), "2026-01-01", "2026-03-20"),
      ["2026-03-10"],
    );
  });

  it("includes the end date but nothing after it", () => {
    const r = rule({ start_date: "2026-01-31", end_date: "2026-03-31" });
    assert.deepStrictEqual(occurrenceDates(r, "2026-01-01", "2026-12-31"), [
      "2026-01-31",
      "2026-02-28",
      "2026-03-31",
    ]);
    assert.strictEqual(occurrenceAllowed(r, "2026-03-31"), true);
    assert.strictEqual(occurrenceAllowed(r, "2026-04-30"), false);
  });

  it("uses whichever of end_date and cancellation_date comes first", () => {
    const cancelledFirst = rule({
      start_date: "2026-01-01",
      interval_unit: "day",
      cancellation_date: "2026-01-10",
      end_date: "2026-06-30",
    });
    assert.deepStrictEqual(occurrenceDates(cancelledFirst, "2026-01-08", "2026-02-01"), [
      "2026-01-08",
      "2026-01-09",
      "2026-01-10",
    ]);
    const endedFirst = rule({
      start_date: "2026-01-01",
      interval_unit: "day",
      cancellation_date: "2026-06-30",
      end_date: "2026-01-10",
    });
    assert.deepStrictEqual(occurrenceDates(endedFirst, "2026-01-08", "2026-02-01"), [
      "2026-01-08",
      "2026-01-09",
      "2026-01-10",
    ]);
  });

  it("stops after payment_limit occurrences", () => {
    const r = rule({ start_date: "2026-01-15", payment_limit: 3 });
    assert.deepStrictEqual(occurrenceDates(r, "2026-01-01", "2026-12-31"), [
      "2026-01-15",
      "2026-02-15",
      "2026-03-15",
    ]);
    assert.strictEqual(nthOccurrence(r, 2), "2026-03-15");
    assert.strictEqual(nthOccurrence(r, 3), null);
    assert.strictEqual(nextOccurrenceAfter(r, "2026-03-15"), null);
  });

  it("stops after one occurrence when auto_renew is off", () => {
    const r = rule({ start_date: "2026-01-15", auto_renew: false });
    assert.deepStrictEqual(occurrenceDates(r, "2026-01-01", "2026-12-31"), ["2026-01-15"]);
    assert.strictEqual(nthOccurrence(r, 1), null);
  });

  it("rejects dates that the schedule never generates", () => {
    const r = rule({ start_date: "2026-01-31" });
    assert.strictEqual(occurrenceAllowed(r, "2026-03-15"), false);
    assert.strictEqual(occurrenceAllowed(r, "2026-02-28"), true);
    assert.strictEqual(occurrenceAllowed(r, "2025-12-31"), false);
  });

  it("ignores is_active — pausing is a status, not a schedule hole", () => {
    const r = rule({ start_date: "2026-01-31", is_active: false });
    assert.deepStrictEqual(occurrenceDates(r, "2026-01-01", "2026-03-31"), [
      "2026-01-31",
      "2026-02-28",
      "2026-03-31",
    ]);
  });

  it("returns nothing when the window is inverted", () => {
    assert.deepStrictEqual(
      occurrenceDates(rule({ start_date: "2026-01-31" }), "2026-05-01", "2026-01-01"),
      [],
    );
  });
});

describe("nextOccurrenceAfter", () => {
  it("is strictly after the given date", () => {
    const r = rule({ start_date: "2026-01-31" });
    assert.strictEqual(nextOccurrenceAfter(r, "2026-01-31"), "2026-02-28");
    assert.strictEqual(nextOccurrenceAfter(r, "2026-02-01"), "2026-02-28");
  });

  it("finds the first occurrence from a date before the start", () => {
    assert.strictEqual(
      nextOccurrenceAfter(rule({ start_date: "2026-05-31" }), "2020-01-01"),
      "2026-05-31",
    );
  });

  it("returns null once the schedule is exhausted", () => {
    const r = rule({ start_date: "2026-01-15", end_date: "2026-03-15" });
    assert.strictEqual(nextOccurrenceAfter(r, "2026-02-01"), "2026-02-15");
    assert.strictEqual(nextOccurrenceAfter(r, "2026-02-15"), "2026-03-15");
    assert.strictEqual(nextOccurrenceAfter(r, "2026-03-15"), null);
  });
});

describe("nthOccurrence", () => {
  it("indexes from zero at the start date", () => {
    const r = rule({ start_date: "2026-01-31" });
    assert.strictEqual(nthOccurrence(r, 0), "2026-01-31");
    assert.strictEqual(nthOccurrence(r, 1), "2026-02-28");
    assert.strictEqual(nthOccurrence(r, 14), "2027-03-31");
  });

  it("rejects negative and boundary-exceeded indexes", () => {
    assert.strictEqual(nthOccurrence(rule({ start_date: "2026-01-31" }), -1), null);
    assert.strictEqual(
      nthOccurrence(rule({ start_date: "2026-01-31", auto_renew: false }), 1),
      null,
    );
  });
});

describe("statusOf", () => {
  const march = { start_date: "2026-03-01", next_date: "2026-03-01" };

  it("marks an unpaid past occurrence overdue", () => {
    assert.strictEqual(statusOf(rule(march), "2026-03-05", new Set(), new Set()), "overdue");
  });

  it("marks today as due today", () => {
    assert.strictEqual(statusOf(rule(march), "2026-03-01", new Set(), new Set()), "due_today");
  });

  it("marks a future occurrence as scheduled", () => {
    assert.strictEqual(statusOf(rule(march), "2026-01-15", new Set(), new Set()), "scheduled");
  });

  it("advances the cursor over paid and skipped occurrences", () => {
    const r = rule(march);
    assert.strictEqual(statusOf(r, "2026-03-05", new Set(["2026-03-01"]), new Set()), "scheduled");
    assert.strictEqual(statusOf(r, "2026-03-05", new Set(), new Set(["2026-03-01"])), "scheduled");
    assert.strictEqual(
      statusOf(r, "2026-06-05", new Set(["2026-03-01", "2026-04-01"]), new Set()),
      "overdue",
    );
  });

  it("reports paused without looking at dates", () => {
    assert.strictEqual(
      statusOf(rule({ ...march, is_active: false }), "2026-03-05", new Set(), new Set()),
      "paused",
    );
  });

  it("reports finished when the schedule has nothing left", () => {
    const exhausted = rule({ ...march, auto_renew: false });
    assert.strictEqual(
      statusOf(exhausted, "2026-03-05", new Set(["2026-03-01"]), new Set()),
      "finished",
    );
    const pastEnd = rule({ ...march, end_date: "2026-03-01" });
    assert.strictEqual(
      statusOf(pastEnd, "2026-05-01", new Set(["2026-03-01"]), new Set()),
      "finished",
    );
  });
});

describe("monthlyEquivalent", () => {
  it("converts each unit to an average calendar month, at the numeric(24,12) scale", () => {
    assert.strictEqual(monthlyEquivalent(rule({ interval_unit: "day", amount: "10" })), "304.375");
    assert.strictEqual(
      monthlyEquivalent(rule({ interval_unit: "day", interval_value: 14, amount: "10" })),
      "21.741071428571",
    );
    assert.strictEqual(
      monthlyEquivalent(rule({ interval_unit: "week", amount: "100" })),
      "434.821428571429",
    );
    assert.strictEqual(
      monthlyEquivalent(rule({ interval_unit: "week", interval_value: 2, amount: "100" })),
      "217.410714285714",
    );
    assert.strictEqual(monthlyEquivalent(rule({ interval_unit: "month", amount: "250" })), "250");
    assert.strictEqual(
      monthlyEquivalent(rule({ interval_unit: "month", interval_value: 3, amount: "250" })),
      "83.333333333333",
    );
    assert.strictEqual(monthlyEquivalent(rule({ interval_unit: "year", amount: "3600" })), "300");
    assert.strictEqual(
      monthlyEquivalent(rule({ interval_unit: "year", interval_value: 2, amount: "1200" })),
      "50",
    );
  });

  it("stays consistent when annualised back to twelve months", () => {
    assert.strictEqual(
      Number(monthlyEquivalent(rule({ interval_unit: "year", amount: "3600" }))) * 12,
      3600,
    );
  });

  it("keeps the exact decimal rather than cents or a binary approximation", () => {
    assert.strictEqual(
      monthlyEquivalent(rule({ interval_unit: "month", amount: "0.000000000001" })),
      "0.000000000001",
    );
    assert.strictEqual(
      monthlyEquivalent(rule({ interval_unit: "month", amount: "1.005" })),
      "1.005",
    );
    assert.strictEqual(
      monthlyEquivalent(rule({ interval_unit: "month", amount: "123456789.999999" })),
      "123456789.999999",
    );
  });

  it("does not zero a small crypto rule before the caller converts it", () => {
    // 0.0001 BTC a week; cut to cents in its own currency this was '0.00'
    assert.strictEqual(
      monthlyEquivalent(rule({ interval_unit: "week", amount: "0.000100000000", currency: "BTC" })),
      "0.000434821429",
    );
  });
});

describe("legacy frequency rules", () => {
  const base = { next_date: "2026-01-05", start_date: null, is_active: true, amount: "50" };

  it("falls back to the old frequency column when the new fields are absent", () => {
    const legacy = { ...base, frequency: "biweekly" };
    assert.deepStrictEqual(occurrenceDates(legacy, "2026-01-01", "2026-02-28"), [
      "2026-01-05",
      "2026-01-19",
      "2026-02-02",
      "2026-02-16",
    ]);
  });

  it("maps daily, weekly, monthly and yearly to interval units", () => {
    assert.deepStrictEqual(
      occurrenceDates({ ...base, frequency: "daily" }, "2026-01-03", "2026-01-06"),
      ["2026-01-05", "2026-01-06"],
    );
    assert.deepStrictEqual(
      occurrenceDates({ ...base, frequency: "weekly" }, "2026-01-05", "2026-01-26"),
      ["2026-01-05", "2026-01-12", "2026-01-19", "2026-01-26"],
    );
    assert.deepStrictEqual(
      occurrenceDates({ ...base, frequency: "monthly" }, "2026-01-01", "2026-04-30"),
      ["2026-01-05", "2026-02-05", "2026-03-05", "2026-04-05"],
    );
    assert.deepStrictEqual(
      occurrenceDates({ ...base, frequency: "yearly" }, "2026-01-01", "2028-12-31"),
      ["2026-01-05", "2027-01-05", "2028-01-05"],
    );
  });

  it("keeps a drifted monthly anchor where the data puts it", () => {
    // A rule the old incremental cron moved from the 31st to the 28th stays on
    // the 28th until the user re-sets the anchor day.
    const drifted = {
      frequency: "monthly",
      next_date: "2026-03-28",
      is_active: true,
      amount: "50",
    };
    assert.deepStrictEqual(occurrenceDates(drifted, "2026-03-01", "2026-06-30"), [
      "2026-03-28",
      "2026-04-28",
      "2026-05-28",
      "2026-06-28",
    ]);
  });
});

describe("toLegacyFrequency", () => {
  it("round-trips the five frequencies the 1.3.2 cron understood", () => {
    assert.strictEqual(toLegacyFrequency("day", 1), "daily");
    assert.strictEqual(toLegacyFrequency("week", 1), "weekly");
    assert.strictEqual(toLegacyFrequency("week", 2), "biweekly");
    assert.strictEqual(toLegacyFrequency("month", 1), "monthly");
    assert.strictEqual(toLegacyFrequency("year", 1), "yearly");
  });

  it("keeps the unit and drops the multiplier for intervals 1.3.2 cannot express", () => {
    // `frequency` is kept only so rolling the container back to finapp:1.3.2
    // still generates something; the exact interval lives in the new columns
    // and survives a re-upgrade.
    assert.strictEqual(toLegacyFrequency("day", 14), "daily");
    assert.strictEqual(toLegacyFrequency("month", 3), "monthly");
    assert.strictEqual(toLegacyFrequency("year", 2), "yearly");
  });

  it("falls back to monthly for an unknown unit", () => {
    assert.strictEqual(toLegacyFrequency("fortnight", 1), "monthly");
    assert.strictEqual(toLegacyFrequency(null, null), "monthly");
  });
});

describe("initialNextDate", () => {
  it("returns the first occurrence on or after today", () => {
    assert.strictEqual(
      initialNextDate(rule({ start_date: "2026-01-31" }), "2026-03-05"),
      "2026-03-31",
    );
    assert.strictEqual(
      initialNextDate(rule({ start_date: "2026-01-31" }), "2026-03-31"),
      "2026-03-31",
    );
  });

  it("keeps a start date that has not happened yet", () => {
    assert.strictEqual(
      initialNextDate(rule({ start_date: "2026-05-31" }), "2026-01-01"),
      "2026-05-31",
    );
  });

  it("returns null once the schedule is exhausted", () => {
    const ended = rule({ start_date: "2026-01-15", end_date: "2026-03-15" });
    assert.strictEqual(initialNextDate(ended, "2026-06-01"), null);
    assert.strictEqual(
      initialNextDate(rule({ start_date: "2026-01-15", payment_limit: 1 }), "2026-06-01"),
      null,
    );
    assert.strictEqual(
      initialNextDate(rule({ start_date: "2026-01-15", auto_renew: false }), "2026-06-01"),
      null,
    );
  });

  it("derives from the legacy frequency when the new fields are absent", () => {
    const legacy = { frequency: "weekly", next_date: "2026-01-05", is_active: true };
    assert.strictEqual(initialNextDate(legacy, "2026-01-08"), "2026-01-12");
  });
});

describe("resolveProjectionWindow", () => {
  it("accepts a window of at most 400 calendar days inclusive", () => {
    assert.deepStrictEqual(resolveProjectionWindow("2026-01-01", "2026-02-09"), {
      ok: true,
      from: "2026-01-01",
      to: "2026-02-09",
    });
    assert.strictEqual(resolveProjectionWindow("2026-01-01", "2027-02-04").ok, true);
  });

  it("rejects a window one day longer than the cap", () => {
    assert.deepStrictEqual(resolveProjectionWindow("2026-01-01", "2027-02-05"), {
      ok: false,
      error: "invalid_date_range",
    });
  });

  it("rejects inverted windows and bounds that are not real dates", () => {
    assert.strictEqual(resolveProjectionWindow("2026-03-01", "2026-01-01").ok, false);
    assert.strictEqual(resolveProjectionWindow("2026-13-01", "2027-01-01").ok, false);
    assert.strictEqual(resolveProjectionWindow("2026-02-30", "2026-03-01").ok, false);
    assert.strictEqual(resolveProjectionWindow(null, null).ok, false);
  });

  it("keeps a single-day window", () => {
    assert.deepStrictEqual(resolveProjectionWindow("2026-05-05", "2026-05-05"), {
      ok: true,
      from: "2026-05-05",
      to: "2026-05-05",
    });
  });
});

describe("buildSchedulePatch", () => {
  it("collects only whitelisted, defined columns", () => {
    const { fields, values } = buildSchedulePatch({
      amount: "25",
      is_active: false,
      bogus: "x",
      note: undefined,
    });
    assert.deepStrictEqual(fields, ["amount = $1", "is_active = $2"]);
    assert.deepStrictEqual(values, ["25", false]);
  });

  it("lets a nullable column be cleared with null", () => {
    const { fields, values } = buildSchedulePatch({ end_date: null, payment_limit: null });
    assert.deepStrictEqual(fields, ["end_date = $1", "payment_limit = $2"]);
    assert.deepStrictEqual(values, [null, null]);
  });

  it("reports an empty patch instead of building invalid SQL", () => {
    assert.deepStrictEqual(buildSchedulePatch({}), { fields: [], values: [], empty: true });
    assert.strictEqual(buildSchedulePatch({ nothing_whitelisted: 1 }).empty, true);
  });

  it("keeps a stable column order regardless of key insertion order", () => {
    const a = buildSchedulePatch({ amount: 1, account_id: 2, currency: "USD" });
    const b = buildSchedulePatch({ currency: "USD", amount: 1, account_id: 2 });
    assert.deepStrictEqual(a.fields, b.fields);
  });

  it("refuses to hand-set next_date — the cursor is derived from the schedule", () => {
    assert.strictEqual(buildSchedulePatch({ next_date: "2026-01-01" }).empty, true);
  });
});

describe("frequencyToSchedule", () => {
  it("maps each legacy frequency to a unit and multiplier", () => {
    assert.deepStrictEqual(frequencyToSchedule("daily"), { unit: "day", value: 1 });
    assert.deepStrictEqual(frequencyToSchedule("weekly"), { unit: "week", value: 1 });
    assert.deepStrictEqual(frequencyToSchedule("biweekly"), { unit: "week", value: 2 });
    assert.deepStrictEqual(frequencyToSchedule("monthly"), { unit: "month", value: 1 });
    assert.deepStrictEqual(frequencyToSchedule("yearly"), { unit: "year", value: 1 });
  });

  it("returns null for anything the old column never meant", () => {
    assert.strictEqual(frequencyToSchedule("fortnightly"), null);
    assert.strictEqual(frequencyToSchedule(undefined), null);
  });
});

describe("dueOccurrence", () => {
  it("reports the stored cursor while it is unpaid", () => {
    const r = rule({ start_date: "2026-03-01", next_date: "2026-03-01" });
    assert.strictEqual(dueOccurrence(r, "2026-03-05", new Set(), new Set()), "2026-03-01");
  });

  it("walks past paid and skipped occurrences", () => {
    const r = rule({ start_date: "2026-03-01", next_date: "2026-03-01" });
    assert.strictEqual(
      dueOccurrence(r, "2026-03-05", new Set(["2026-03-01"]), new Set()),
      "2026-04-01",
    );
    assert.strictEqual(
      dueOccurrence(r, "2026-03-05", new Set(), new Set(["2026-03-01"])),
      "2026-04-01",
    );
  });

  it("returns null once nothing is left", () => {
    const r = rule({ start_date: "2026-03-01", next_date: "2026-03-01", auto_renew: false });
    assert.strictEqual(dueOccurrence(r, "2026-03-05", new Set(["2026-03-01"]), new Set()), null);
  });

  it("still reports a cursor for a paused rule — paying one occurrence by hand stays possible", () => {
    const r = rule({ start_date: "2026-03-01", next_date: "2026-03-01", is_active: false });
    assert.strictEqual(dueOccurrence(r, "2026-03-05", new Set(), new Set()), "2026-03-01");
  });
});

describe("planRuleRun", () => {
  it("creates every missed occurrence and parks the cursor in the future", () => {
    const plan = planRuleRun(rule({ next_date: "2026-01-31" }), "2026-03-31");
    assert.deepStrictEqual(plan.toCreate, ["2026-01-31", "2026-02-28", "2026-03-31"]);
    assert.deepStrictEqual(plan.rewound, []);
    assert.strictEqual(plan.nextDate, "2026-04-30");
    assert.strictEqual(plan.finished, false);
  });

  it("keeps the catch-up cap and reports what it had to rewind", () => {
    const plan = planRuleRun(
      rule({ interval_unit: "day", start_date: "2026-01-01", next_date: "2026-01-01" }),
      "2026-01-30",
      { limit: 10 },
    );
    assert.strictEqual(plan.toCreate.length, 10);
    assert.strictEqual(plan.toCreate[0], "2026-01-01");
    assert.strictEqual(plan.rewound[0], "2026-01-11");
    assert.strictEqual(plan.rewound.length, 20);
    assert.strictEqual(plan.rewound[19], "2026-01-30");
    assert.strictEqual(plan.nextDate, "2026-01-31");
  });

  it("does not create a skipped occurrence but still advances past it", () => {
    const plan = planRuleRun(rule({ next_date: "2026-01-31" }), "2026-03-31", {
      skipped: new Set(["2026-02-28"]),
    });
    assert.deepStrictEqual(plan.toCreate, ["2026-01-31", "2026-03-31"]);
    assert.deepStrictEqual(plan.rewound, []);
  });

  it("treats an already-paid date as settled", () => {
    const plan = planRuleRun(rule({ next_date: "2026-01-31" }), "2026-02-28", {
      paid: new Set(["2026-01-31"]),
    });
    assert.deepStrictEqual(plan.toCreate, ["2026-02-28"]);
    assert.strictEqual(plan.nextDate, "2026-03-31");
  });

  it("finishes on the end date and parks the cursor on the last allowed day", () => {
    const plan = planRuleRun(
      rule({ next_date: "2026-01-31", end_date: "2026-03-01" }),
      "2026-06-30",
    );
    assert.deepStrictEqual(plan.toCreate, ["2026-01-31", "2026-02-28"]);
    assert.strictEqual(plan.finished, true);
    assert.strictEqual(plan.lastDate, "2026-02-28");
    assert.strictEqual(plan.nextDate, "2026-02-28");
  });

  it("stops at the payment limit", () => {
    const plan = planRuleRun(rule({ payment_limit: 2, next_date: "2026-01-31" }), "2026-12-31");
    assert.deepStrictEqual(plan.toCreate, ["2026-01-31", "2026-02-28"]);
    assert.strictEqual(plan.finished, true);
  });

  it("pays a non-renewing rule once and is done", () => {
    const plan = planRuleRun(rule({ auto_renew: false, next_date: "2026-01-31" }), "2026-05-31");
    assert.deepStrictEqual(plan.toCreate, ["2026-01-31"]);
    assert.strictEqual(plan.finished, true);
    assert.strictEqual(plan.lastDate, "2026-01-31");
  });

  it("snaps a stored cursor that no longer fits the schedule", () => {
    const plan = planRuleRun(
      rule({ billing_anchor_day: 15, start_date: "2026-01-15", next_date: "2026-01-31" }),
      "2026-03-31",
    );
    assert.deepStrictEqual(plan.toCreate, ["2026-02-15", "2026-03-15"]);
    assert.strictEqual(plan.nextDate, "2026-04-15");
  });

  it("leaves a rule that is not due yet untouched", () => {
    const plan = planRuleRun(rule({ next_date: "2026-05-31" }), "2026-03-31");
    assert.deepStrictEqual(plan.toCreate, []);
    assert.deepStrictEqual(plan.rewound, []);
    assert.strictEqual(plan.nextDate, "2026-05-31");
    assert.strictEqual(plan.finished, false);
  });

  it("reports an exhausted schedule instead of looping", () => {
    const plan = planRuleRun(
      rule({ next_date: null, start_date: "2026-01-31", payment_limit: 0, end_date: "2026-01-01" }),
      "2026-06-30",
    );
    assert.deepStrictEqual(plan.toCreate, []);
    assert.strictEqual(plan.finished, true);
    assert.strictEqual(plan.nextDate, null);
  });
});

describe("projectOccurrences", () => {
  const rent = rule({
    id: 1,
    note: "Rent",
    category_name: "Housing",
    account_name: "Checking",
    start_date: "2026-01-31",
  });
  const salary = rule({
    id: 2,
    type: "income",
    amount: "2500.000000000000",
    note: "Payday",
    start_date: "2026-01-05",
    billing_anchor_day: 5,
    interval_value: 1,
  });

  it("flattens every rule into one date-ordered list", () => {
    const rows = projectOccurrences([rent, salary], {}, "2026-02-01", "2026-03-31");
    assert.deepStrictEqual(
      rows.map((o) => `${o.rule_id}:${o.date}`),
      ["2:2026-02-05", "1:2026-02-28", "2:2026-03-05", "1:2026-03-31"],
    );
  });

  it("orders same-day occurrences by rule id", () => {
    const rows = projectOccurrences([salary, rent], {}, "2026-01-01", "2026-01-31");
    assert.deepStrictEqual(
      rows.filter((o) => o.date === "2026-01-31").map((o) => o.rule_id),
      [1],
    );
    assert.strictEqual(rows[0].date <= rows[rows.length - 1].date, true);
  });

  it("labels an occurrence from the rule note, then category, then account", () => {
    const rows = projectOccurrences(
      [
        rule({ id: 3, note: null, category_name: "Food", account_name: "Card" }),
        rule({ id: 4, note: "Gym", category_name: null, account_name: "Card" }),
      ],
      {},
      "2026-01-01",
      "2026-01-31",
    );
    assert.strictEqual(rows.find((o) => o.rule_id === 3).name, "Food");
    assert.strictEqual(rows.find((o) => o.rule_id === 4).name, "Gym");
  });

  it("carries paid and skipped flags from the exception maps", () => {
    const flags = {
      paid: new Map([[1, new Set(["2026-02-28"])]]),
      skipped: new Map([[1, new Set(["2026-03-31"])]]),
    };
    const rows = projectOccurrences([rent], flags, "2026-02-01", "2026-03-31");
    assert.strictEqual(rows.find((o) => o.date === "2026-02-28").paid, true);
    assert.strictEqual(rows.find((o) => o.date === "2026-02-28").skipped, false);
    assert.strictEqual(rows.find((o) => o.date === "2026-03-31").skipped, true);
  });

  it("keeps amounts as the numeric strings pg returns", () => {
    const [row] = projectOccurrences([rent], {}, "2026-02-01", "2026-02-28");
    assert.strictEqual(row.amount, "100.000000000000");
    assert.strictEqual(typeof row.amount, "string");
  });

  it("carries the owning user so a shared rule keeps unique calendar UIDs", () => {
    const rows = projectOccurrences([rule({ id: 7, user_id: 42 })], {}, "2026-01-01", "2026-01-31");
    assert.strictEqual(rows[0].user_id, 42);
  });

  it("contributes nothing for a window past the end date or the payment limit", () => {
    assert.deepStrictEqual(
      projectOccurrences(
        [rule({ id: 5, start_date: "2026-01-31", end_date: "2026-02-01" })],
        {},
        "2026-03-01",
        "2026-06-30",
      ),
      [],
    );
    assert.deepStrictEqual(
      projectOccurrences(
        [rule({ id: 6, start_date: "2026-01-31", payment_limit: 1 })],
        {},
        "2026-03-01",
        "2026-06-30",
      ),
      [],
    );
  });

  it("returns an empty list for an inverted window", () => {
    assert.deepStrictEqual(projectOccurrences([rent], {}, "2026-04-01", "2026-01-01"), []);
  });

  it("tags rows as subscriptions and carries is_owner for the chip actions", () => {
    const [own] = projectOccurrences(
      [rule({ id: 8, is_owner: true })],
      {},
      "2026-01-01",
      "2026-01-31",
    );
    assert.partialDeepStrictEqual(own, { kind: "subscription", rule_id: 8, is_owner: true });
    const [shared] = projectOccurrences(
      [rule({ id: 9, is_owner: false })],
      {},
      "2026-01-01",
      "2026-01-31",
    );
    assert.strictEqual(shared.is_owner, false);
    // a row without the flag never claims ownership
    const [unknown] = projectOccurrences([rule({ id: 10 })], {}, "2026-01-01", "2026-01-31");
    assert.strictEqual(unknown.is_owner, false);
  });
});

describe("mergeOccurrences", () => {
  const sub = (rule_id, date) => ({ kind: "subscription", rule_id, date });
  const inst = (installment_id, date) => ({ kind: "debt_installment", installment_id, date });

  it("orders by date, then kind, then the row id", () => {
    const merged = mergeOccurrences(
      [sub(5, "2026-03-01"), sub(2, "2026-03-01"), sub(1, "2026-03-02")],
      [inst(9, "2026-03-01"), inst(3, "2026-03-01"), inst(4, "2026-02-28")],
    );
    assert.deepStrictEqual(
      merged.map((o) => `${o.date}:${o.kind}:${o.rule_id ?? o.installment_id}`),
      [
        "2026-02-28:debt_installment:4",
        "2026-03-01:debt_installment:3",
        "2026-03-01:debt_installment:9",
        "2026-03-01:subscription:2",
        "2026-03-01:subscription:5",
        "2026-03-02:subscription:1",
      ],
    );
  });

  it("gives the same order whichever list comes first", () => {
    const a = [sub(2, "2026-03-01"), sub(7, "2026-03-04")];
    const b = [inst(2, "2026-03-01"), inst(1, "2026-03-04")];
    assert.deepStrictEqual(mergeOccurrences(a, b), mergeOccurrences(b, a));
  });

  it("is empty for empty inputs", () => {
    assert.deepStrictEqual(mergeOccurrences([], []), []);
  });
});
