import { describe, it } from "node:test";
import {
  addMonths,
  monthIndex,
  monthlyPace,
  projectGoal,
} from "../src/lib/server/goal-projection.ts";
import { expect } from "./helpers.ts";

describe("monthlyPace", () => {
  it("is zero without data", () => {
    expect(monthlyPace([])).toBe(0);
    expect(monthlyPace(null)).toBe(0);
  });

  it("averages the last three months, or fewer when there are less", () => {
    expect(monthlyPace([100, 200, 300, 400])).toBeCloseTo(300);
    expect(monthlyPace([50])).toBe(50);
    expect(monthlyPace([-10, 110])).toBe(50);
  });
});

describe("addMonths", () => {
  it("adds whole months and clamps the day", () => {
    expect(addMonths("2026-01-15", 3)).toBe("2026-04-15");
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-12-15", 2)).toBe("2027-02-15");
    expect(addMonths("2024-01-31", 1)).toBe("2024-02-29");
  });
});

describe("monthIndex", () => {
  it("differs by one across a year boundary", () => {
    expect(monthIndex("2027-01-01") - monthIndex("2026-12-01")).toBe(1);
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
    expect(r.reached).toBe(true);
    expect(r.projectedDate).toBe(today);
    expect(r.monthlyNeeded).toBe(0);
    expect(r.remaining).toBe(0);
  });

  it("extrapolates the pace to a reach date", () => {
    const r = projectGoal({
      current: 100,
      target: 400,
      movements: [100, 100, 100],
      today,
    });
    expect(r.pace).toBe(100);
    expect(r.projectedDate).toBe("2026-04-15");
    expect(r.monthlyNeeded).toBeNull();
  });

  it("rounds the months up", () => {
    const r = projectGoal({
      current: 0,
      target: 250,
      movements: [100, 100, 100],
      today,
    });
    expect(r.projectedDate).toBe("2026-04-15");
  });

  it("cannot project from a zero or negative pace", () => {
    expect(
      projectGoal({ current: 100, target: 400, movements: [0, 0], today }).projectedDate,
    ).toBeNull();
    expect(
      projectGoal({ current: 100, target: 400, movements: [-50, -10], today }).projectedDate,
    ).toBeNull();
  });

  it("computes the monthly amount still needed for a deadline", () => {
    const r = projectGoal({
      current: 100,
      target: 400,
      movements: [],
      targetDate: "2026-07-01",
      today,
    });
    expect(r.monthlyNeeded).toBe(50);
  });

  it("asks for the whole remainder once the deadline has passed", () => {
    const r = projectGoal({
      current: 100,
      target: 400,
      movements: [],
      targetDate: "2025-12-01",
      today,
    });
    expect(r.monthlyNeeded).toBe(300);
  });
});
