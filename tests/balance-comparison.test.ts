import assert from "node:assert/strict";
import { test } from "node:test";
import Decimal from "decimal.js";
import { compareDailyChanges } from "../src/lib/server/balance-comparison.ts";

function comparison(asOf: string, rows: [string, string][] = []) {
  const { days, monthsUsed } = compareDailyChanges(
    rows.map(([date, change]) => ({ date, change: new Decimal(change) })),
    asOf,
  );
  return {
    monthsUsed,
    days: days.map((item) => ({
      day: item.day,
      current: item.current?.toString() ?? null,
      median: item.median?.toString() ?? null,
      lower: item.lower?.toString() ?? null,
      upper: item.upper?.toString() ?? null,
    })),
  };
}

test("daily balance comparison accumulates signed cash flows as exact amounts through today", () => {
  const { days, monthsUsed } = comparison("2026-01-02", [
    ["2026-01-01", "0.1"],
    ["2026-01-01", "0.2"],
    ["2026-01-02", "-0.15"],
    ["2026-01-03", "500"],
  ]);
  assert.equal(monthsUsed, 0);
  assert.equal(days.length, 31);
  assert.deepEqual(days.slice(0, 3), [
    { day: 1, current: "0.3", median: null, lower: null, upper: null },
    { day: 2, current: "0.15", median: null, lower: null, upper: null },
    { day: 3, current: null, median: null, lower: null, upper: null },
  ]);
});

test("sparse comparison uses historical months with activity and omits days past their ends", () => {
  const { days, monthsUsed } = comparison("2024-03-08", [
    ["2023-12-01", "-10"],
    ["2024-02-02", "30"],
    ["2024-02-29", "5"],
  ]);
  assert.equal(monthsUsed, 2);
  assert.deepEqual(days[0], { day: 1, current: "0", median: "-5", lower: "-7.5", upper: "-2.5" });
  assert.deepEqual(days[1], { day: 2, current: "0", median: "10", lower: "0", upper: "20" });
  assert.deepEqual(days[28], {
    day: 29,
    current: null,
    median: "12.5",
    lower: "1.25",
    upper: "23.75",
  });
  assert.deepEqual(days[29], {
    day: 30,
    current: null,
    median: "-10",
    lower: null,
    upper: null,
  });
});
