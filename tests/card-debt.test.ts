// @ts-nocheck -- ported suites run untyped; typed coverage grows with new tests

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  calculateCardDebt,
  parseTransactionKindFields,
  reconcileStatement,
} from "../src/lib/server/card-debt.ts";

const terms = {
  creditLimit: "10000",
  graceDays: 55,
  purchaseRateBps: 2999,
  cashRateBps: 3999,
  dayCount: "actual365",
  rounding: "half_up",
  paymentPriority: "fees_interest_principal",
};

const november = {
  id: 1,
  periodStart: "2026-11-01",
  periodEnd: "2026-11-30",
  openingDebt: "0",
  closingDebt: "1000",
  interestCharged: "0",
  feesCharged: "0",
  minPayment: "100",
  graceDueAmount: "1000",
  dueDate: "2026-12-22",
};

function tx(overrides) {
  return {
    id: 1,
    amount: "1000",
    type: "expense",
    date: "2026-11-10",
    postingDate: null,
    operationKind: "purchase",
    postingStatus: "posted",
    parentId: null,
    ...overrides,
  };
}

describe("parseTransactionKindFields", () => {
  it("defaults to a posted regular movement", () => {
    assert.deepStrictEqual(parseTransactionKindFields({}).data, {
      operationKind: "regular",
      postingDate: null,
      postingStatus: "posted",
    });
  });

  it("refuses unknown kinds, statuses and fake posting dates", () => {
    assert.strictEqual(parseTransactionKindFields({ operation_kind: "magic" }).ok, false);
    assert.strictEqual(parseTransactionKindFields({ posting_status: "wish" }).ok, false);
    assert.strictEqual(parseTransactionKindFields({ posting_date: "2026-02-30" }).ok, false);
    assert.strictEqual(parseTransactionKindFields({ operation_kind: null }).ok, false);
  });
});

describe("calculateCardDebt", () => {
  it("pays a purchase inside grace: no interest, debt cleared after anchor", () => {
    const snapshot = calculateCardDebt({
      terms,
      statements: [november],
      transactions: [
        tx({ id: 1 }),
        tx({
          id: 2,
          type: "income",
          amount: "1000",
          date: "2026-12-01",
          operationKind: "repayment",
        }),
      ],
      asOf: "2026-12-15",
    });
    assert.strictEqual(snapshot.totalDebt, "0");
    assert.strictEqual(snapshot.accruedInterestEstimate, "0");
    assert.strictEqual(snapshot.availableLimit, "10000");
    assert.strictEqual(snapshot.nextPayment.dueDate, "2026-12-22");
    assert.strictEqual(snapshot.nextPayment.minPayment, "100");
  });

  it("underpaying the grace amount accrues interest from the anchor date", () => {
    const snapshot = calculateCardDebt({
      terms,
      statements: [november],
      transactions: [
        tx({ id: 1 }),
        tx({
          id: 2,
          type: "income",
          amount: "400",
          date: "2026-12-01",
          operationKind: "repayment",
        }),
      ],
      asOf: "2026-12-15",
    });
    assert.strictEqual(snapshot.totalDebt, "600");
    // 600 × 29.99% × 15/365 (2026-11-30 → 2026-12-15), rounded once.
    assert.strictEqual(snapshot.accruedInterestEstimate, "7.39");
    assert.strictEqual(snapshot.graceAtRisk, "600");
  });

  it("cash withdrawals accrue from their own date at the cash rate", () => {
    const snapshot = calculateCardDebt({
      terms,
      statements: [],
      transactions: [tx({ operationKind: "cash_withdrawal", date: "2026-12-01" })],
      asOf: "2026-12-11",
    });
    assert.strictEqual(snapshot.totalDebt, "1000");
    // 1000 × 39.99% × 10/365.
    assert.strictEqual(snapshot.accruedInterestEstimate, "10.96");
  });

  it("pending holds stay out of debt but reduce the available limit", () => {
    const snapshot = calculateCardDebt({
      terms,
      statements: [],
      transactions: [
        tx({ id: 1, amount: "500" }),
        tx({ id: 2, amount: "500", postingStatus: "pending", date: "2026-12-01" }),
      ],
      asOf: "2026-12-10",
    });
    assert.strictEqual(snapshot.totalDebt, "500");
    assert.strictEqual(snapshot.pendingHolds, "500");
    assert.strictEqual(snapshot.availableLimit, "9000");
  });

  it("a refund reduces the purchase bucket it returns against", () => {
    const snapshot = calculateCardDebt({
      terms: { ...terms, purchaseRateBps: 0 },
      statements: [],
      transactions: [
        tx({ id: 1, amount: "1000" }),
        tx({ id: 2, type: "income", amount: "300", operationKind: "refund", date: "2026-11-20" }),
      ],
      asOf: "2026-11-25",
    });
    assert.strictEqual(snapshot.totalDebt, "700");
    assert.strictEqual(snapshot.accruedInterestEstimate, "0");
  });

  it("without a rate for an accruing bucket the estimate is null, not zero", () => {
    const snapshot = calculateCardDebt({
      terms: { ...terms, purchaseRateBps: null },
      statements: [november],
      transactions: [tx({ id: 1 })],
      asOf: "2026-12-15",
    });
    assert.strictEqual(snapshot.accruedInterestEstimate, null);
  });
});

describe("reconcileStatement", () => {
  const previous = {
    ...november,
    id: 0,
    periodStart: "2026-10-01",
    periodEnd: "2026-10-31",
    closingDebt: "500",
    graceDueAmount: null,
    dueDate: null,
  };
  const current = {
    ...november,
    openingDebt: "500",
    closingDebt: "1400",
    interestCharged: "10",
    feesCharged: "5",
  };
  const movements = [
    tx({ id: 1, amount: "1000", date: "2026-11-10" }),
    tx({ id: 2, amount: "10", operationKind: "interest_charge", date: "2026-11-30" }),
    tx({ id: 3, amount: "5", operationKind: "fee", date: "2026-11-30" }),
    tx({ id: 4, type: "income", amount: "115", operationKind: "repayment", date: "2026-11-20" }),
  ];

  it("matches a closing debt explained by the movements", () => {
    const result = reconcileStatement({ statement: current, previous, transactions: movements });
    assert.strictEqual(result.status, "matched");
    assert.strictEqual(result.expectedClosingDebt, "1400");
    assert.strictEqual(result.variance, "0");
  });

  it("classifies a one-kopeck variance as rounding, larger as discrepancy", () => {
    const rounding = reconcileStatement({
      statement: { ...current, closingDebt: "1400.01" },
      previous,
      transactions: movements,
    });
    assert.strictEqual(rounding.status, "rounding");
    assert.strictEqual(rounding.variance, "0.01");
    const off = reconcileStatement({
      statement: { ...current, closingDebt: "1500" },
      previous,
      transactions: movements,
    });
    assert.strictEqual(off.status, "discrepancy");
    assert.strictEqual(off.variance, "100");
  });
});
