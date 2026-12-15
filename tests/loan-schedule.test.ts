// @ts-nocheck -- ported suites run untyped; typed coverage grows with new tests
import { describe, it } from "node:test";
import Decimal from "decimal.js";
import {
  generateLoanSchedule,
  parseLoanTermsBody,
  recalculateAfterEarlyRepayment,
} from "../src/lib/server/loan-schedule.ts";
import { expect } from "./helpers.ts";

const baseTerms = {
  annualRateBps: 1200,
  termMonths: 12,
  paymentType: "annuity",
  startDate: "2026-01-01",
  firstPaymentDate: "2026-02-01",
  contractPayment: null,
  dayCount: "actual365",
  rounding: "half_up",
  digits: 2,
};

const sum = (rows, pick) =>
  rows.reduce((total, row) => total.plus(row[pick]), new Decimal(0)).toFixed();

describe("parseLoanTermsBody", () => {
  it("refuses reversed dates, bad types and out-of-range rates", () => {
    expect(parseLoanTermsBody({ ...baseTerms, first_payment_date: "2025-12-01" }).ok).toBe(false);
    expect(parseLoanTermsBody({ ...baseTerms, payment_type: "bullet" }).ok).toBe(false);
    expect(parseLoanTermsBody({ ...baseTerms, annual_rate_bps: -1 }).ok).toBe(false);
    expect(parseLoanTermsBody({ ...baseTerms, term_months: 0 }).ok).toBe(false);
  });

  it("accepts a contract payment as a decimal", () => {
    const body = {
      annual_rate_bps: 1200,
      term_months: 12,
      payment_type: "annuity",
      start_date: "2026-01-01",
      first_payment_date: "2026-02-01",
      contract_payment: "11000",
    };
    const result = parseLoanTermsBody(body);
    expect(result.ok).toBe(true);
    expect(result.data.contractPayment).toBe("11000");
  });
});

describe("generateLoanSchedule", () => {
  it("builds an annuity ending at exactly zero principal", () => {
    const generated = generateLoanSchedule({ ...baseTerms, principal: "120000" });
    expect(generated.ok).toBe(true);
    expect(generated.rows.length).toBe(12);
    expect(generated.rows[11].balanceAfter).toBe("0");
    expect(sum(generated.rows, "principalPart")).toBe("120000");
    // First month: 31 days of interest on 120000 at 12%.
    expect(generated.rows[0].interestPart).toBe("1223.01");
    const payments = new Set(generated.rows.slice(0, 11).map((row) => row.amount));
    expect(payments.size).toBe(1);
  });

  it("builds a differentiated schedule with equal principal shares", () => {
    const generated = generateLoanSchedule({
      ...baseTerms,
      principal: "120000",
      paymentType: "differentiated",
    });
    expect(generated.ok).toBe(true);
    expect(generated.rows.every((row) => row.principalPart === "10000")).toBe(true);
    expect(generated.rows[0].amount).toBe("11223.01");
    expect(generated.rows[11].balanceAfter).toBe("0");
  });

  it("splits a zero-rate loan exactly, remainder on the last row", () => {
    const generated = generateLoanSchedule({
      ...baseTerms,
      principal: "1000",
      annualRateBps: 0,
      termMonths: 3,
    });
    expect(generated.ok).toBe(true);
    expect(generated.rows.map((row) => row.amount)).toEqual(["333.33", "333.33", "333.34"]);
  });

  it("honours actualActual across a leap-year boundary", () => {
    const generated = generateLoanSchedule({
      ...baseTerms,
      principal: "36600",
      annualRateBps: 1000,
      termMonths: 2,
      startDate: "2027-12-01",
      firstPaymentDate: "2028-01-01",
      dayCount: "actualActual",
      paymentType: "differentiated",
    });
    expect(generated.ok).toBe(true);
    // Dec 2027: 31 days at /365. Jan 2028 is leap, but that interest is the
    // second row's, on the remaining 18300 for 31 days at /366.
    expect(generated.rows[0].interestPart).toBe("310.85");
    expect(generated.rows[1].interestPart).toBe("155");
  });

  it("refuses a contract payment that does not cover interest", () => {
    const generated = generateLoanSchedule({
      ...baseTerms,
      principal: "120000",
      contractPayment: "100",
    });
    expect(generated.ok).toBe(false);
  });
});

describe("recalculateAfterEarlyRepayment", () => {
  const generated = generateLoanSchedule({ ...baseTerms, principal: "120000" });
  const schedule = generated.rows;

  it("reduce_term keeps the payment and shortens the schedule", () => {
    const result = recalculateAfterEarlyRepayment({
      terms: { ...baseTerms, principal: "120000" },
      schedule,
      paidThroughPosition: 1,
      earlyDate: "2026-02-01",
      extraAmount: "20000",
      mode: "reduce_term",
    });
    expect(result.ok).toBe(true);
    expect(result.rows.length).toBeLessThan(11);
    expect(result.rows[0].amount).toBe(schedule[0].amount);
    expect(result.rows[result.rows.length - 1].balanceAfter).toBe("0");
  });

  it("reduce_payment keeps the remaining count and lowers the payment", () => {
    const result = recalculateAfterEarlyRepayment({
      terms: { ...baseTerms, principal: "120000" },
      schedule,
      paidThroughPosition: 1,
      earlyDate: "2026-02-01",
      extraAmount: "20000",
      mode: "reduce_payment",
    });
    expect(result.ok).toBe(true);
    expect(result.rows.length).toBe(11);
    expect(Number(result.rows[0].amount)).toBeLessThan(Number(schedule[0].amount));
  });

  it("refuses an amount that only covers accrued interest", () => {
    const result = recalculateAfterEarlyRepayment({
      terms: { ...baseTerms, principal: "120000" },
      schedule,
      paidThroughPosition: 1,
      earlyDate: "2026-02-15",
      extraAmount: "100",
      mode: "reduce_term",
    });
    expect(result.ok).toBe(false);
    expect(result.error).toBe("errors.early_repayment_too_small");
  });
});
