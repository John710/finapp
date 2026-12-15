// @ts-nocheck -- ported suites run untyped; typed coverage grows with new tests
import { describe, it } from "node:test";
import {
  calculateCardDebt,
  parseTransactionKindFields,
  reconcileStatement,
} from "../src/lib/server/card-debt.ts";
import { expect } from "./helpers.ts";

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
    expect(parseTransactionKindFields({}).data).toEqual({
      operationKind: "regular",
      postingDate: null,
      postingStatus: "posted",
    });
  });

  it("refuses unknown kinds, statuses and fake posting dates", () => {
    expect(parseTransactionKindFields({ operation_kind: "magic" }).ok).toBe(false);
    expect(parseTransactionKindFields({ posting_status: "wish" }).ok).toBe(false);
    expect(parseTransactionKindFields({ posting_date: "2026-02-30" }).ok).toBe(false);
    expect(parseTransactionKindFields({ operation_kind: null }).ok).toBe(false);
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
    expect(snapshot.totalDebt).toBe("0");
    expect(snapshot.accruedInterestEstimate).toBe("0");
    expect(snapshot.availableLimit).toBe("10000");
    expect(snapshot.nextPayment.dueDate).toBe("2026-12-22");
    expect(snapshot.nextPayment.minPayment).toBe("100");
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
    expect(snapshot.totalDebt).toBe("600");
    // 600 × 29.99% × 15/365 (2026-11-30 → 2026-12-15), rounded once.
    expect(snapshot.accruedInterestEstimate).toBe("7.39");
    expect(snapshot.graceAtRisk).toBe("600");
  });

  it("cash withdrawals accrue from their own date at the cash rate", () => {
    const snapshot = calculateCardDebt({
      terms,
      statements: [],
      transactions: [tx({ operationKind: "cash_withdrawal", date: "2026-12-01" })],
      asOf: "2026-12-11",
    });
    expect(snapshot.totalDebt).toBe("1000");
    // 1000 × 39.99% × 10/365.
    expect(snapshot.accruedInterestEstimate).toBe("10.96");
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
    expect(snapshot.totalDebt).toBe("500");
    expect(snapshot.pendingHolds).toBe("500");
    expect(snapshot.availableLimit).toBe("9000");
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
    expect(snapshot.totalDebt).toBe("700");
    expect(snapshot.accruedInterestEstimate).toBe("0");
  });

  it("without a rate for an accruing bucket the estimate is null, not zero", () => {
    const snapshot = calculateCardDebt({
      terms: { ...terms, purchaseRateBps: null },
      statements: [november],
      transactions: [tx({ id: 1 })],
      asOf: "2026-12-15",
    });
    expect(snapshot.accruedInterestEstimate).toBe(null);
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
    expect(result.status).toBe("matched");
    expect(result.expectedClosingDebt).toBe("1400");
    expect(result.variance).toBe("0");
  });

  it("classifies a one-kopeck variance as rounding, larger as discrepancy", () => {
    const rounding = reconcileStatement({
      statement: { ...current, closingDebt: "1400.01" },
      previous,
      transactions: movements,
    });
    expect(rounding.status).toBe("rounding");
    expect(rounding.variance).toBe("0.01");
    const off = reconcileStatement({
      statement: { ...current, closingDebt: "1500" },
      previous,
      transactions: movements,
    });
    expect(off.status).toBe("discrepancy");
    expect(off.variance).toBe("100");
  });
});
