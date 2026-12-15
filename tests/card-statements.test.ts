// @ts-nocheck -- ported suites run untyped; typed coverage grows with new tests
import { describe, it } from "node:test";
import {
  findStatementOverlap,
  parseCardStatementBody,
  parseCardTermsBody,
  periodsOverlap,
} from "../src/lib/server/card-statements.ts";
import { expect } from "./helpers.ts";

describe("parseCardTermsBody", () => {
  it("parses a full terms replacement with defaults", () => {
    const result = parseCardTermsBody({ credit_limit: "140000" });
    expect(result.ok).toBe(true);
    expect(result.data).toEqual({
      creditLimit: "140000",
      graceDays: 0,
      statementDay: null,
      paymentDay: null,
      minPaymentPercent: null,
      minPaymentFloor: null,
      purchaseRateBps: null,
      cashRateBps: null,
      dayCount: "actual365",
      rounding: "half_up",
      paymentPriority: "fees_interest_principal",
      note: null,
    });
  });

  it("accepts explicit nulls and boundary values", () => {
    const result = parseCardTermsBody({
      credit_limit: 186000,
      grace_days: 50,
      statement_day: 28,
      payment_day: null,
      min_payment_percent: "3.5",
      min_payment_floor: "0",
      purchase_rate_bps: 2999,
      cash_rate_bps: null,
      day_count: "actualActual",
      rounding: "down",
      payment_priority: "interest_principal_fees",
      note: "test",
    });
    expect(result.ok).toBe(true);
    expect(result.data.creditLimit).toBe("186000");
    expect(result.data.minPaymentPercent).toBe("3.5");
  });

  it("refuses out-of-range and malformed values", () => {
    expect(parseCardTermsBody({}).ok).toBe(false);
    expect(parseCardTermsBody({ credit_limit: "-1" }).ok).toBe(false);
    expect(parseCardTermsBody({ credit_limit: "1e3" }).ok).toBe(false);
    expect(parseCardTermsBody({ credit_limit: "100", grace_days: 366 }).ok).toBe(false);
    expect(parseCardTermsBody({ credit_limit: "100", statement_day: 31 }).ok).toBe(false);
    expect(parseCardTermsBody({ credit_limit: "100", min_payment_percent: "101" }).ok).toBe(false);
    expect(parseCardTermsBody({ credit_limit: "100", day_count: "30/360" }).ok).toBe(false);
    expect(parseCardTermsBody({ credit_limit: "100", rounding: "bankers" }).ok).toBe(false);
    expect(parseCardTermsBody({ credit_limit: "100", payment_priority: "whatever" }).ok).toBe(
      false,
    );
    expect(parseCardTermsBody(null).ok).toBe(false);
  });
});

describe("parseCardStatementBody", () => {
  it("defaults money fields and keeps signed debts", () => {
    const result = parseCardStatementBody({
      period_start: "2026-11-01",
      period_end: "2026-11-30",
      closing_debt: "-100.25",
    });
    expect(result.ok).toBe(true);
    expect(result.data.openingDebt).toBe("0");
    expect(result.data.closingDebt).toBe("-100.25");
    expect(result.data.interestCharged).toBe("0");
    expect(result.data.minPayment).toBe(null);
    expect(result.data.source).toBe("manual");
  });

  it("refuses reversed periods, fake dates and negative charges", () => {
    expect(
      parseCardStatementBody({ period_start: "2026-12-01", period_end: "2026-11-30" }).ok,
    ).toBe(false);
    expect(
      parseCardStatementBody({ period_start: "2026-02-30", period_end: "2026-03-01" }).ok,
    ).toBe(false);
    expect(
      parseCardStatementBody({
        period_start: "2026-11-01",
        period_end: "2026-11-30",
        interest_charged: "-5",
      }).ok,
    ).toBe(false);
    expect(
      parseCardStatementBody({
        period_start: "2026-11-01",
        period_end: "2026-11-30",
        source: "bank",
      }).ok,
    ).toBe(false);
  });
});

describe("period overlap", () => {
  const rows = [
    { id: 1, periodStart: "2026-11-01", periodEnd: "2026-11-30" },
    { id: 2, periodStart: "2026-12-01", periodEnd: "2026-12-31" },
  ];

  it("treats shared boundary days as overlapping", () => {
    expect(periodsOverlap("2026-11-30", "2026-12-15", "2026-11-01", "2026-11-30")).toBe(true);
    expect(periodsOverlap("2026-10-01", "2026-10-31", "2026-11-01", "2026-11-30")).toBe(false);
  });

  it("finds an overlap and excludes the statement being edited", () => {
    const hit = findStatementOverlap(rows, { periodStart: "2026-12-15", periodEnd: "2027-01-15" });
    expect(hit?.id).toBe(2);
    const self = findStatementOverlap(rows, {
      id: 2,
      periodStart: "2026-12-01",
      periodEnd: "2026-12-31",
    });
    expect(self).toBe(null);
  });
});
