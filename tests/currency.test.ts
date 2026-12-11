// @ts-nocheck -- ported from the JS vitest suite; typed coverage grows with new tests
import { describe, it } from "node:test";
import Decimal from "decimal.js";
import {
  convertAmount,
  convertAmountDecimal,
  toDisplayNumber,
} from "../src/lib/server/currency.ts";
import { expect } from "./helpers.ts";

// The shape loadRates() produces (camelCase) — the old PG-row shape is gone.
const rates = [
  { fromCurrency: "USD", toCurrency: "RUB", rate: "92.5" },
  { fromCurrency: "EUR", toCurrency: "USD", rate: "1.08" },
  { fromCurrency: "BTC", toCurrency: "USD", rate: "65000.123456789012" },
];

describe("convertAmountDecimal", () => {
  it("converts with a direct rate", () => {
    expect(convertAmountDecimal("100", "USD", "RUB", rates).toString()).toBe("9250");
  });

  it("passes the same currency through unchanged", () => {
    expect(convertAmountDecimal("1500.000000000000", "USD", "USD", rates).toString()).toBe("1500");
  });

  it("converts via USD (from->USD, USD->to)", () => {
    expect(convertAmountDecimal("10", "EUR", "RUB", rates).toString()).toBe("999");
  });

  it("inverts a to-USD rate for crypto targets", () => {
    // 2 * 65000.123456789012 * 92.5 — exact decimal arithmetic
    expect(convertAmountDecimal("2", "BTC", "RUB", rates).toString()).toBe("12025022.83950596722");
  });

  it("inverts via USD (RUB -> USD -> EUR)", () => {
    const result = convertAmountDecimal("9250", "RUB", "EUR", rates).toString();
    expect(result.startsWith("92.59259259")).toBe(true);
  });

  it("converts USD into a crypto stored only as crypto->USD", () => {
    // 130000.246913578024 USD / 65000.123456789012 = 2 BTC
    expect(
      convertAmountDecimal("130000.246913578024", "USD", "BTC", rates)
        .toDecimalPlaces(12)
        .toString(),
    ).toBe("2");
    expect(convertAmount(100, "USD", "BTC", rates)).not.toBe(null);
  });

  it("converts a crypto into USD with the stored rate", () => {
    expect(convertAmountDecimal("2", "BTC", "USD", rates).toString()).toBe("130000.246913578024");
  });

  it("converts fiat into crypto through USD", () => {
    // 10 EUR = 10.8 USD = 10.8 / 65000.123456789012 BTC
    const result = convertAmountDecimal("10", "EUR", "BTC", rates);
    expect(result.times("65000.123456789012").toDecimalPlaces(12).toString()).toBe("10.8");
  });

  it("returns null for USD into an unknown crypto", () => {
    expect(convertAmountDecimal("100", "USD", "ETH", rates)).toBe(null);
  });

  it("returns null when no path exists", () => {
    expect(convertAmountDecimal("1", "USD", "JPY", rates)).toBe(null);
  });

  it("returns null with no rates", () => {
    expect(convertAmountDecimal("1", "USD", "EUR", [])).toBe(null);
  });

  it("avoids binary float drift on 0.1-style values", () => {
    expect(convertAmountDecimal("0.1", "USD", "RUB", rates).times("3").toString()).toBe("27.75");
  });
});

describe("convertAmount (number wrapper)", () => {
  it("returns numbers for route/SQL callers", () => {
    expect(convertAmount("100", "USD", "RUB", rates)).toBe(9250);
    expect(convertAmount("1", "USD", "JPY", rates)).toBe(null);
  });
});

describe("toDisplayNumber", () => {
  it("rounds fiat once, half-up, from the exact value", () => {
    // (1.005).toFixed(2) and (2.675).toFixed(2) round down through the float
    expect(toDisplayNumber("1.005000000000", "USD")).toBe(1.01);
    expect(toDisplayNumber(new Decimal("2.675"), "EUR")).toBe(2.68);
    expect(toDisplayNumber("-2.675", "RUB")).toBe(-2.68);
    expect(toDisplayNumber(new Decimal("0.1").plus("0.2"), "USD")).toBe(0.3);
  });

  it("keeps 8 decimals for codes outside the fiat list", () => {
    expect(toDisplayNumber("0.000000014000", "BTC")).toBe(0.00000001);
    expect(toDisplayNumber("0.000000015000", "ETH")).toBe(0.00000002);
    expect(toDisplayNumber("0.000000010000", "USD")).toBe(0);
  });
});
