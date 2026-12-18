import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  addMonths,
  monthIndex,
  monthlyPace,
  projectGoal,
} from "../src/lib/server/goal-projection.ts";

describe("monthlyPace", () => {
  it("is zero without data", () => {
    assert.strictEqual(monthlyPace([]), 0);
    assert.strictEqual(monthlyPace(null), 0);
  });

  it("averages the last three months, or fewer when there are less", () => {
    assert.ok(Math.abs(monthlyPace([100, 200, 300, 400]) - 300) < 0.005);
    assert.strictEqual(monthlyPace([50]), 50);
    assert.strictEqual(monthlyPace([-10, 110]), 50);
  });
});

describe("addMonths", () => {
  it("adds whole months and clamps the day", () => {
    assert.strictEqual(addMonths("2026-01-15", 3), "2026-04-15");
    assert.strictEqual(addMonths("2026-01-31", 1), "2026-02-28");
    assert.strictEqual(addMonths("2026-12-15", 2), "2027-02-15");
    assert.strictEqual(addMonths("2024-01-31", 1), "2024-02-29");
  });
});

describe("monthIndex", () => {
  it("differs by one across a year boundary", () => {
    assert.strictEqual(monthIndex("2027-01-01") - monthIndex("2026-12-01"), 1);
  });
});

describe("projectGoal", () => {
  const today = "2026-01-15";

  it("reports reached when the target is met", () => {
    const r = projectGoal({
      current: 1000,
      target: 1000,
      movements: [100],
      today,
    });
    assert.strictEqual(r.reached, true);
    assert.strictEqual(r.projectedDate, today);
    assert.strictEqual(r.monthlyNeeded, 0);
    assert.strictEqual(r.remaining, 0);
  });

  it("extrapolates the pace to a reach date", () => {
    const r = projectGoal({
      current: 100,
      target: 400,
      movements: [100, 100, 100],
      today,
    });
    assert.strictEqual(r.pace, 100);
    assert.strictEqual(r.projectedDate, "2026-04-15");
    assert.strictEqual(r.monthlyNeeded, null);
  });

  it("rounds the months up", () => {
    const r = projectGoal({
      current: 0,
      target: 250,
      movements: [100, 100, 100],
      today,
    });
    assert.strictEqual(r.projectedDate, "2026-04-15");
  });

  it("cannot project from a zero or negative pace", () => {
    assert.strictEqual(
      projectGoal({ current: 100, target: 400, movements: [0, 0], today }).projectedDate,
      null,
    );
    assert.strictEqual(
      projectGoal({ current: 100, target: 400, movements: [-50, -10], today }).projectedDate,
      null,
    );
  });

  it("computes the monthly amount still needed for a deadline", () => {
    const r = projectGoal({
      current: 100,
      target: 400,
      movements: [],
      targetDate: "2026-07-01",
      today,
    });
    assert.strictEqual(r.monthlyNeeded, 50);
  });

  it("asks for the whole remainder once the deadline has passed", () => {
    const r = projectGoal({
      current: 100,
      target: 400,
      movements: [],
      targetDate: "2025-12-01",
      today,
    });
    assert.strictEqual(r.monthlyNeeded, 300);
  });
});
