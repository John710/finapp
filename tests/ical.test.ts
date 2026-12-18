// @ts-nocheck -- ported from the JS vitest suite; typed coverage grows with new tests

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildFeed } from "../src/lib/server/ical.ts";

// The feed is consumed by calendar clients, not by our own UI, so the contract
// that matters is RFC 5545: CRLF endings, 75-octet folding, escaped text and a
// UID that stays identical between refreshes (a changed UID duplicates events).

function occurrence(overrides = {}) {
  return {
    rule_id: 11,
    user_id: 7,
    name: "Netflix",
    date: "2026-11-03",
    amount: "15.990000000000",
    currency: "EUR",
    type: "expense",
    account_name: "Main card",
    paid: false,
    skipped: false,
    is_active: true,
    ...overrides,
  };
}

const opts = {
  calendarName: "FinApp subscriptions",
  uidHost: "finapp.example",
  generatedAt: "2026-10-28T09:00:00Z",
};

describe("buildFeed", () => {
  it("wraps the events in a VCALENDAR envelope", () => {
    const text = buildFeed([occurrence()], opts);
    assert.strictEqual(text.startsWith("BEGIN:VCALENDAR\r\n"), true);
    assert.strictEqual(text.endsWith("END:VCALENDAR\r\n"), true);
    assert.ok(text.includes("VERSION:2.0"));
    assert.ok(text.includes("PRODID:-//FinApp//Recurring//EN"));
    assert.ok(text.includes("CALSCALE:GREGORIAN"));
    assert.ok(text.includes("METHOD:PUBLISH"));
    assert.ok(text.includes("BEGIN:VEVENT"));
    assert.ok(text.includes("END:VEVENT"));
  });

  it("uses CRLF everywhere and never a bare newline", () => {
    const text = buildFeed([occurrence(), occurrence({ rule_id: 12 })], opts);
    assert.strictEqual(text.includes("\n\r"), false);
    const withoutCrlf = text.replace(/\r\n/g, "");
    assert.strictEqual(withoutCrlf.includes("\n"), false);
    assert.strictEqual(withoutCrlf.includes("\r"), false);
  });

  it("emits all-day dates without RRULE", () => {
    const text = buildFeed([occurrence()], opts);
    assert.ok(text.includes("DTSTART;VALUE=DATE:20261103"));
    assert.ok(text.includes("DTEND;VALUE=DATE:20261104"));
    assert.ok(!text.includes("RRULE"));
    assert.ok(text.includes("DTSTAMP:20261028T090000Z"));
  });

  it("keeps the UID stable for the same rule occurrence", () => {
    const first = buildFeed([occurrence()], opts);
    const second = buildFeed([occurrence()], { ...opts, generatedAt: "2026-10-29T09:00:00Z" });
    const uid = (line) => line.match(/^UID:(.*)$/m)[1];
    assert.strictEqual(uid(second), uid(first));
    assert.ok(uid(first).includes("11-2026-11-03"));
    assert.ok(uid(first).includes("finapp.example"));
  });

  it("gives every occurrence its own event", () => {
    const text = buildFeed(
      [
        occurrence({ date: "2026-11-03" }),
        occurrence({ date: "2026-12-03" }),
        occurrence({ rule_id: 12, date: "2026-11-03" }),
      ],
      opts,
    );
    assert.strictEqual(text.split("BEGIN:VEVENT").length - 1, 3);
  });

  it("escapes the characters RFC 5545 reserves in TEXT values", () => {
    const text = buildFeed([occurrence({ name: "Groceries, milk; eggs\nand \\more" })], opts);
    const summary = text.split("\r\n").find((line) => line.startsWith("SUMMARY:"));
    assert.strictEqual(summary, "SUMMARY:Groceries\\, milk\\; eggs\\nand \\\\more");
  });

  it("turns every kind of line break — CRLF, lone CR, LF — into one escaped \\n", () => {
    const text = buildFeed([occurrence({ name: "a\r\nb\rc\nd" })], opts);
    const summary = text.split("\r\n").find((line) => line.startsWith("SUMMARY:"));
    assert.strictEqual(summary, "SUMMARY:a\\nb\\nc\\nd");
    // no raw CR is left anywhere outside the CRLF line endings
    assert.ok(!text.replace(/\r\n/g, "").includes("\r"));
  });

  it("folds lines longer than 75 octets", () => {
    const text = buildFeed([occurrence({ name: "A".repeat(200) })], opts);
    for (const line of text.split("\r\n")) {
      assert.ok(Buffer.byteLength(line) <= 75);
    }
    // A folded continuation starts with a space and the value survives intact.
    assert.ok(text.replace(/\r\n /g, "").includes("SUMMARY:" + "A".repeat(200)));
  });

  it("leaves out occurrences the user skipped", () => {
    const text = buildFeed([occurrence(), occurrence({ rule_id: 12, skipped: true })], opts);
    assert.strictEqual(text.split("BEGIN:VEVENT").length - 1, 1);
    assert.ok(!text.includes("12-"));
  });

  it("marks paid occurrences so a refresh does not hide them", () => {
    const text = buildFeed([occurrence({ paid: true })], opts);
    assert.strictEqual(text.split("BEGIN:VEVENT").length - 1, 1);
    assert.ok(text.includes("STATUS:CONFIRMED"));
    assert.ok(text.includes("X-FINAPP-PAID:20261103"));
  });

  it("carries the amount as a comment so the entry stays readable", () => {
    const text = buildFeed([occurrence()], opts);
    const description = text.split("\r\n").find((line) => line.startsWith("DESCRIPTION:"));
    assert.ok(description.includes("15.99"));
    assert.ok(description.includes("EUR"));
    assert.ok(description.includes("Main card"));
  });

  it("trims trailing zeros out of the amount instead of rounding", () => {
    const text = buildFeed([occurrence({ amount: "120.000000000000" })], opts);
    assert.ok(text.includes("120"));
    assert.ok(!text.includes("120.0000"));
  });

  it("labels income occurrences differently from bills", () => {
    const bills = buildFeed([occurrence()], opts);
    const salary = buildFeed([occurrence({ type: "income", name: "Salary" })], opts);
    assert.ok(salary.includes("SUMMARY:Salary"));
    assert.notStrictEqual(salary, bills);
  });

  it("returns an empty calendar for no occurrences", () => {
    const text = buildFeed([], opts);
    assert.ok(text.includes("BEGIN:VCALENDAR"));
    assert.ok(!text.includes("BEGIN:VEVENT"));
  });

  it("publishes the calendar name clients show in their list", () => {
    const text = buildFeed([], opts);
    assert.ok(text.includes("X-WR-CALNAME:FinApp subscriptions"));
  });

  it("refuses a feed window without dates", () => {
    assert.ok(!buildFeed([occurrence({ date: null })], opts).includes("BEGIN:VEVENT"));
  });
});

describe("buildFeed debt installments", () => {
  // A row of loadInstallmentOccurrences(), with the account name the feed route adds
  function installment(overrides = {}) {
    return {
      kind: "debt_installment",
      installment_id: 11,
      debt_id: 4,
      user_id: 7,
      name: "Car loan · Bob",
      date: "2026-11-15",
      amount: "33.330000000000",
      currency: "USD",
      debt_type: "borrow",
      paid: false,
      skipped: false,
      is_owner: true,
      account_name: "Main card",
      ...overrides,
    };
  }
  const lines = (text) => text.replace(/\r\n /g, "").split("\r\n");
  const uids = (text) => lines(text).filter((line) => line.startsWith("UID:"));

  it("uses its own UID prefix, distinct from a subscription with the same id", () => {
    const text = buildFeed([occurrence({ rule_id: 11, date: "2026-11-15" }), installment()], opts);
    assert.deepStrictEqual(uids(text), [
      "UID:finapp-7-11-2026-11-15@finapp.example",
      "UID:finapp-debt-7-11-2026-11-15@finapp.example",
    ]);
  });

  it("summarises with the debt name and counterparty, escaped", () => {
    const text = buildFeed([installment({ name: "Loan, car · Smith; Jones\\Co\nLtd" })], opts);
    assert.ok(lines(text).includes("SUMMARY:Loan\\, car · Smith\\; Jones\\\\Co\\nLtd"));
  });

  it("describes amount, currency and account, and leaves an unseen account out", () => {
    const withAccount = buildFeed([installment()], opts);
    assert.ok(lines(withAccount).includes("DESCRIPTION:33.33 · USD · Main card"));
    const without = buildFeed([installment({ account_name: null })], opts);
    assert.ok(lines(without).includes("DESCRIPTION:33.33 · USD"));
  });

  it("is transparent, marks only paid ones and drops skipped ones", () => {
    const text = buildFeed(
      [
        installment({ installment_id: 1, date: "2026-11-15", paid: true }),
        installment({ installment_id: 2, date: "2026-12-15", skipped: true }),
        installment({ installment_id: 3, date: "2027-01-15" }),
      ],
      opts,
    );
    assert.deepStrictEqual(uids(text), [
      "UID:finapp-debt-7-1-2026-11-15@finapp.example",
      "UID:finapp-debt-7-3-2027-01-15@finapp.example",
    ]);
    assert.ok(!text.includes("20261215"));
    assert.deepStrictEqual(text.match(/X-FINAPP-PAID:/g), ["X-FINAPP-PAID:"]);
    assert.ok(text.includes("X-FINAPP-PAID:20261115"));
    assert.strictEqual(text.match(/TRANSP:TRANSPARENT/g).length, 2);
  });
});
