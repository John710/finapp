import assert from "node:assert/strict";
import { test } from "node:test";
import { budgetPeriodBounds } from "../src/lib/server/budget-period.ts";

test("monthly budgets include the whole current month", () => {
  assert.deepEqual(budgetPeriodBounds("month", new Date(2026, 11, 22, 23, 45)), {
    start: "2026-12-01",
    end: "2027-01-01",
  });
  assert.deepEqual(budgetPeriodBounds("month", new Date(2027, 0, 1)), {
    start: "2027-01-01",
    end: "2027-02-01",
  });
});

test("weekly budgets switch to a new week on local Monday", () => {
  assert.deepEqual(budgetPeriodBounds("week", new Date(2027, 0, 3, 23, 45)), {
    start: "2026-12-28",
    end: "2027-01-04",
  });
  assert.deepEqual(budgetPeriodBounds("week", new Date(2027, 0, 4)), {
    start: "2027-01-04",
    end: "2027-01-11",
  });
});
