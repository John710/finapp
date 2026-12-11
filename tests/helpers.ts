/**
 * FinApp — shared test helpers: a minimal expect (matching the assertion
 * surface the ported suites use) and the temporary-database migrator.
 */
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";

type AnyFn = (...args: never[]) => unknown;

function matchObject(actual: unknown, expected: unknown): boolean {
  if (Object.is(actual, expected)) return true;
  if (
    typeof actual !== "object" ||
    actual === null ||
    typeof expected !== "object" ||
    expected === null
  ) {
    return false;
  }
  if (Array.isArray(expected)) {
    return (
      Array.isArray(actual) &&
      expected.length === actual.length &&
      expected.every((item, i) => matchObject(actual[i], item))
    );
  }
  const record = actual as Record<string, unknown>;
  return Object.entries(expected as Record<string, unknown>).every(([key, value]) =>
    matchObject(record[key], value),
  );
}

function makeExpect(actual: unknown, negated: boolean) {
  const check = (pass: boolean, message: () => string) => {
    if (negated ? pass : !pass) {
      throw new assert.AssertionError({ message: `${negated ? "not: " : ""}${message()}` });
    }
  };
  const self = {
    toBe(expected: unknown) {
      check(
        Object.is(actual, expected),
        () => `expected ${String(actual)} to be ${String(expected)}`,
      );
    },
    toEqual(expected: unknown) {
      check(
        deepEqual(actual, expected),
        () => `expected ${JSON.stringify(actual)} to equal ${JSON.stringify(expected)}`,
      );
    },
    toMatchObject(expected: unknown) {
      check(
        matchObject(actual, expected),
        () => `expected ${JSON.stringify(actual)} to match object ${JSON.stringify(expected)}`,
      );
    },
    toBeCloseTo(expected: number, digits = 2) {
      const pass = typeof actual === "number" && Math.abs(actual - expected) < 0.5 * 10 ** -digits;
      check(pass, () => `expected ${String(actual)} to be close to ${expected}`);
    },
    toThrow() {
      let threw = false;
      try {
        (actual as AnyFn)();
      } catch {
        threw = true;
      }
      check(threw, () => "expected function to throw");
    },
    toContain(expected: unknown) {
      const pass =
        (typeof actual === "string" && actual.includes(String(expected))) ||
        (Array.isArray(actual) && actual.includes(expected));
      check(pass, () => `expected ${String(actual)} to contain ${String(expected)}`);
    },
    toHaveLength(expected: number) {
      const length = (actual as { length?: unknown })?.length;
      check(length === expected, () => `expected length ${String(length)} to be ${expected}`);
    },
    toBeNull() {
      check(actual === null, () => `expected ${String(actual)} to be null`);
    },
    toBeUndefined() {
      check(actual === undefined, () => "expected undefined");
    },
    toBeDefined() {
      check(actual !== undefined, () => "expected a defined value");
    },
    toBeTruthy() {
      check(Boolean(actual), () => `expected ${String(actual)} to be truthy`);
    },
    toBeFalsy() {
      check(!actual, () => `expected ${String(actual)} to be falsy`);
    },
    toBeGreaterThan(expected: number) {
      check(
        typeof actual === "number" && actual > expected,
        () => `expected ${String(actual)} > ${expected}`,
      );
    },
    toBeGreaterThanOrEqual(expected: number) {
      check(
        typeof actual === "number" && actual >= expected,
        () => `expected ${String(actual)} >= ${expected}`,
      );
    },
    toBeLessThan(expected: number) {
      check(
        typeof actual === "number" && actual < expected,
        () => `expected ${String(actual)} < ${expected}`,
      );
    },
    toBeLessThanOrEqual(expected: number) {
      check(
        typeof actual === "number" && actual <= expected,
        () => `expected ${String(actual)} <= ${expected}`,
      );
    },
    toBeInstanceOf(ctor: new (...args: never[]) => unknown) {
      check(actual instanceof ctor, () => `expected instance of ${ctor.name}`);
    },
    toMatch(expected: string | RegExp) {
      const pass =
        typeof expected === "string"
          ? String(actual).includes(expected)
          : expected.test(String(actual));
      check(pass, () => `expected ${String(actual)} to match ${String(expected)}`);
    },
    get not() {
      return makeExpect(actual, !negated);
    },
  };
  return self;
}

function deepEqual(a: unknown, b: unknown): boolean {
  try {
    assert.deepEqual(a, b);
    return true;
  } catch {
    return false;
  }
}

/** Minimal vitest-style expect over node:assert (the ported suites' surface). */
export function expect(actual: unknown) {
  return makeExpect(actual, false);
}

/** Applies the shipped SQLite migrations to the test DATABASE_URL file. */
export async function migrateTestDb(): Promise<void> {
  const Database = (await import("better-sqlite3")).default;
  const { drizzle } = await import("drizzle-orm/better-sqlite3");
  const { migrate } = await import("drizzle-orm/better-sqlite3/migrator");
  const file = (process.env.DATABASE_URL ?? "").replace(/^file:/, "");
  const here = path.dirname(fileURLToPath(import.meta.url));
  const folder = path.join(here, "..", "src", "lib", "db", "migrations-sqlite");
  const sqlite = new Database(file);
  sqlite.pragma("foreign_keys = ON");
  migrate(drizzle(sqlite), { migrationsFolder: folder });
  sqlite.close();
}
