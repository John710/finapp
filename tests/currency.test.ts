// @ts-nocheck -- ported from the JS vitest suite; typed coverage grows with new tests

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import Decimal from "decimal.js";
import {
  convertAmount,
  convertAmountDecimal,
  toDisplayNumber,
} from "../src/lib/server/currency.ts";

// The shape loadRates() produces (camelCase) — the old PG-row shape is gone.
const rates = [
  { fromCurrency: "USD", toCurrency: "RUB", rate: "92.5" },
  { fromCurrency: "EUR", toCurrency: "USD", rate: "1.08" },
  { fromCurrency: "BTC", toCurrency: "USD", rate: "65000.123456789012" },
];

describe("convertAmountDecimal", () => {
  it("converts with a direct rate", () => {
    assert.strictEqual(convertAmountDecimal("100", "USD", "RUB", rates).toString(), "9250");
  });

  it("passes the same currency through unchanged", () => {
    assert.strictEqual(
      convertAmountDecimal("1500.000000000000", "USD", "USD", rates).toString(),
      "1500",
    );
  });

  it("converts via USD (from->USD, USD->to)", () => {
    assert.strictEqual(convertAmountDecimal("10", "EUR", "RUB", rates).toString(), "999");
  });

  it("inverts a to-USD rate for crypto targets", () => {
    // 2 * 65000.123456789012 * 92.5 — exact decimal arithmetic
    assert.strictEqual(
      convertAmountDecimal("2", "BTC", "RUB", rates).toString(),
      "12025022.83950596722",
    );
  });

  it("inverts via USD (RUB -> USD -> EUR)", () => {
    const result = convertAmountDecimal("9250", "RUB", "EUR", rates).toString();
    assert.strictEqual(result.startsWith("92.59259259"), true);
  });

  it("converts USD into a crypto stored only as crypto->USD", () => {
    // 130000.246913578024 USD / 65000.123456789012 = 2 BTC
    assert.strictEqual(
      convertAmountDecimal("130000.246913578024", "USD", "BTC", rates)
        .toDecimalPlaces(12)
        .toString(),
      "2",
    );
    assert.notStrictEqual(convertAmount(100, "USD", "BTC", rates), null);
  });

  it("converts a crypto into USD with the stored rate", () => {
    assert.strictEqual(
      convertAmountDecimal("2", "BTC", "USD", rates).toString(),
      "130000.246913578024",
    );
  });

  it("converts fiat into crypto through USD", () => {
    // 10 EUR = 10.8 USD = 10.8 / 65000.123456789012 BTC
    const result = convertAmountDecimal("10", "EUR", "BTC", rates);
    assert.strictEqual(result.times("65000.123456789012").toDecimalPlaces(12).toString(), "10.8");
  });

  it("returns null for USD into an unknown crypto", () => {
    assert.strictEqual(convertAmountDecimal("100", "USD", "ETH", rates), null);
  });

  it("returns null when no path exists", () => {
    assert.strictEqual(convertAmountDecimal("1", "USD", "JPY", rates), null);
  });

  it("returns null with no rates", () => {
    assert.strictEqual(convertAmountDecimal("1", "USD", "EUR", []), null);
  });

  it("avoids binary float drift on 0.1-style values", () => {
    assert.strictEqual(
      convertAmountDecimal("0.1", "USD", "RUB", rates).times("3").toString(),
      "27.75",
    );
  });
});

describe("convertAmount (number wrapper)", () => {
  it("returns numbers for route/SQL callers", () => {
    assert.strictEqual(convertAmount("100", "USD", "RUB", rates), 9250);
    assert.strictEqual(convertAmount("1", "USD", "JPY", rates), null);
  });
});

describe("toDisplayNumber", () => {
  it("rounds fiat once, half-up, from the exact value", () => {
    // (1.005).toFixed(2) and (2.675).toFixed(2) round down through the float
    assert.strictEqual(toDisplayNumber("1.005000000000", "USD"), 1.01);
    assert.strictEqual(toDisplayNumber(new Decimal("2.675"), "EUR"), 2.68);
    assert.strictEqual(toDisplayNumber("-2.675", "RUB"), -2.68);
    assert.strictEqual(toDisplayNumber(new Decimal("0.1").plus("0.2"), "USD"), 0.3);
  });

  it("keeps 8 decimals for codes outside the fiat list", () => {
    assert.strictEqual(toDisplayNumber("0.000000014000", "BTC"), 0.00000001);
    assert.strictEqual(toDisplayNumber("0.000000015000", "ETH"), 0.00000002);
    assert.strictEqual(toDisplayNumber("0.000000010000", "USD"), 0);
  });
});
