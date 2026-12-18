// @ts-nocheck -- ported from the JS vitest suite; typed coverage grows with new tests

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  applyRules,
  compilePattern,
  matchesCondition,
  normalizeText,
  RULE_ACTIONS,
  RULE_FIELDS,
  RULE_OPS,
  ruleMatches,
  selectMatchingRules,
} from "../src/lib/server/rule-engine.ts";

// FinApp - the rule engine, checked without a database.
//
// The engine is the part a person trusts with the whole ledger, so the checks are about the
// awkward cases: the two spellings of "Пятёрочка", a pattern that would match everything, and a
// rule that names a category somebody deleted last week.

const PACKS_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "src",
  "lib",
  "server",
  "rule_packs",
);

/** A row as a bank writes it; tests override what they need. */
function row(overrides = {}) {
  return {
    id: 1,
    priority: 100,
    conditions_op: "and",
    conditions: [{ field: "note", op: "contains", value: "ПЯТЁРОЧКА" }],
    actions: [{ op: "set_category", value: 7 }],
    ...overrides,
  };
}

describe("normalizeText", () => {
  it("makes the same text of a bank’s two spellings", () => {
    assert.strictEqual(normalizeText("Пятёрочка"), normalizeText("ПЯТЕРОЧКА"));
    assert.strictEqual(normalizeText("Café"), "CAFE");
    assert.strictEqual(normalizeText(null), "");
  });
});

describe("compilePattern", () => {
  it("refuses a pattern that matches an empty string", () => {
    assert.throws(() => compilePattern(""));
    assert.throws(() => compilePattern(".*"));
  });

  it("refuses a broken expression", () => {
    assert.throws(() => compilePattern("["));
  });

  it("accepts a pattern and matches case-insensitively", () => {
    const pattern = compilePattern("^ozon");
    assert.strictEqual(pattern.test(normalizeText("OZON.RU")), true);
    assert.strictEqual(pattern.test(normalizeText("SBERBANK")), false);
  });
});

describe("matchesCondition", () => {
  const tx = {
    type: "expense",
    amount: 500,
    date: "2026-05-01",
    note: "ПЯТЁРОЧКА 123",
    account_id: 3,
  };

  it("compares text after normalization", () => {
    assert.strictEqual(
      matchesCondition({ field: "note", op: "contains", value: "пятерочка" }, tx),
      true,
    );
    assert.strictEqual(
      matchesCondition({ field: "note", op: "starts_with", value: "ПЯТ" }, tx),
      true,
    );
    assert.strictEqual(
      matchesCondition({ field: "note", op: "ends_with", value: "123" }, tx),
      true,
    );
    assert.strictEqual(
      matchesCondition({ field: "note", op: "not_contains", value: "OZON" }, tx),
      true,
    );
    assert.strictEqual(
      matchesCondition({ field: "note", op: "equals", value: "ПЯТЁРОЧКА 123" }, tx),
      true,
    );
  });

  it("compares an amount with its sign", () => {
    assert.strictEqual(matchesCondition({ field: "amount", op: "lt", value: 0 }, tx), true);
    assert.strictEqual(
      matchesCondition({ field: "amount", op: "gt", value: 0 }, { ...tx, type: "income" }),
      true,
    );
    assert.strictEqual(matchesCondition({ field: "amount", op: "gte", value: 500 }, tx), false);
  });

  it("compares a date as calendar days", () => {
    assert.strictEqual(
      matchesCondition({ field: "date", op: "equals", value: "2026-05-01" }, tx),
      true,
    );
    assert.strictEqual(
      matchesCondition({ field: "date", op: "gte", value: "2026-05-01" }, tx),
      true,
    );
    assert.strictEqual(
      matchesCondition({ field: "date", op: "lt", value: "2026-05-01" }, tx),
      false,
    );
  });

  it("never matches an unknown field or operator", () => {
    assert.strictEqual(matchesCondition({ field: "note", op: "shouts", value: "x" }, tx), false);
    assert.strictEqual(matchesCondition({ field: "mood", op: "equals", value: "x" }, tx), false);
  });
});

describe("ruleMatches", () => {
  const tx = { type: "expense", amount: 100, date: "2026-05-01", note: "OZON", account_id: 1 };

  it('requires every condition with "and"', () => {
    const rule = row({
      conditions_op: "and",
      conditions: [
        { field: "note", op: "contains", value: "OZON" },
        { field: "amount", op: "gt", value: 1000 },
      ],
    });
    assert.strictEqual(ruleMatches(rule, tx), false);
  });

  it('accepts one of them with "or"', () => {
    const rule = row({
      conditions_op: "or",
      conditions: [
        { field: "note", op: "contains", value: "OZON" },
        { field: "amount", op: "gt", value: 1000 },
      ],
    });
    assert.strictEqual(ruleMatches(rule, tx), true);
  });

  it("does not match a rule without conditions", () => {
    assert.strictEqual(ruleMatches(row({ conditions: [] }), tx), false);
  });
});

describe("selectMatchingRules", () => {
  it("runs by priority, then by id", () => {
    const tx = {
      type: "expense",
      amount: 100,
      date: "2026-05-01",
      note: "ПЯТЁРОЧКА",
      account_id: 1,
    };
    const rules = [
      row({ id: 5, priority: 20 }),
      row({ id: 2, priority: 10 }),
      row({ id: 3, priority: 10 }),
    ];
    assert.deepStrictEqual(
      selectMatchingRules(rules, tx).map((rule) => rule.id),
      [2, 3, 5],
    );
  });
});

describe("applyRules", () => {
  const tx = {
    type: "expense",
    amount: 500,
    date: "2026-05-01",
    note: "ПЯТЁРОЧКА",
    account_id: 1,
    category_id: null,
    tags: [],
  };

  it("sets the category of the first matching rule", () => {
    const rules = [
      row({ id: 1, priority: 10, actions: [{ op: "set_category", value: 7 }] }),
      row({ id: 2, priority: 20, actions: [{ op: "set_category", value: 9 }] }),
    ];
    assert.strictEqual(applyRules(rules, tx).patch.category_id, 7);
  });

  it("never replaces a category the person chose", () => {
    const { patch } = applyRules([row()], { ...tx, category_id: 4 });
    assert.strictEqual(patch.category_id, undefined);
  });

  it("skips a category or a tag that no longer exists", () => {
    const known = { categories: new Set([9]), tags: new Set([1]) };
    const rules = [
      row({
        actions: [
          { op: "set_category", value: 7 },
          { op: "add_tag", value: 2 },
        ],
      }),
    ];
    const { patch } = applyRules(rules, tx, { known });
    assert.strictEqual(patch.category_id, undefined);
    assert.strictEqual(patch.tags, undefined);
  });

  it("keeps the bank text when a rule rewrites the note", () => {
    const rules = [row({ actions: [{ op: "set_note", value: "Продукты" }] })];
    const { patch } = applyRules(rules, tx);
    assert.strictEqual(patch.note, "Продукты");
    assert.strictEqual(patch.original_note, "ПЯТЁРОЧКА");
  });

  it("appends to the note once, not on every run", () => {
    const rules = [row({ actions: [{ op: "append_note", value: "#еда" }] })];
    assert.strictEqual(applyRules(rules, tx).patch.note, "ПЯТЁРОЧКА #еда");
    assert.strictEqual(applyRules(rules, { ...tx, note: "ПЯТЁРОЧКА #еда" }).patch.note, undefined);
  });

  it("adds a tag without repeating it", () => {
    const known = { categories: new Set(), tags: new Set([3]) };
    const rules = [
      row({ id: 1, actions: [{ op: "add_tag", value: 3 }] }),
      row({ id: 2, priority: 200, actions: [{ op: "add_tag", value: 3 }] }),
    ];
    assert.deepStrictEqual(applyRules(rules, tx, { known }).patch.tags, [3]);
  });

  it("reports the ids of the rules that matched", () => {
    const rules = [row({ id: 11 }), row({ id: 12 })];
    assert.deepStrictEqual(applyRules(rules, tx).matchedRuleIds, [11, 12]);
  });
});

describe("the shipped rule packs", () => {
  for (const lang of ["ru", "en"]) {
    it(`${lang} is a valid pack`, () => {
      const pack = JSON.parse(readFileSync(join(PACKS_DIR, `${lang}.json`), "utf8"));
      assert.strictEqual(pack.key, lang);
      assert.ok(pack.rules.length > 0);
      for (const rule of pack.rules) {
        assert.strictEqual(typeof rule.name, "string");
        assert.strictEqual(rule.conditions_op === "and" || rule.conditions_op === "or", true);
        assert.ok(rule.conditions.length > 0);
        assert.ok(rule.actions.length > 0);
        for (const condition of rule.conditions) {
          assert.ok(RULE_FIELDS.includes(condition.field));
          assert.ok(RULE_OPS.includes(condition.op));
          assert.ok(String(condition.value).length > 0);
        }
        for (const action of rule.actions) {
          assert.ok(RULE_ACTIONS.includes(action.op));
          // A pack ships with the image, so it names a category by its name, never by an id.
          if (action.op === "set_category") assert.strictEqual(typeof action.value, "string");
        }
      }
    });
  }
});
