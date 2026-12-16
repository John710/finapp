/** Shared negotiation and Russian fallback contracts, independent of domain data and URLs. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  FALLBACK_LOCALE,
  messageFallback,
  negotiateLocale,
  resolveLocale,
  supportedLocale,
  withFallback,
} from "@/i18n/core";

describe("suite locale contract", () => {
  const locales = ["en", "ru", "pt-BR"];
  it("uses Russian as fallback independently from the default URL locale", () => {
    assert.equal(FALLBACK_LOCALE, "ru");
    assert.equal(negotiateLocale(null, locales), "ru");
    assert.equal(resolveLocale({ locales, acceptLanguage: "de" }), "ru");
  });
  it("matches language tags without losing canonical casing", () => {
    assert.equal(supportedLocale("PT-br", locales), "pt-BR");
    assert.equal(supportedLocale("en-US", locales), "en");
    assert.equal(supportedLocale("unsupported", locales), undefined);
  });
  it("respects language weights, region fallback and exclusions", () => {
    assert.equal(negotiateLocale("en;q=0.3,ru;q=0.9", locales), "ru");
    assert.equal(negotiateLocale("de;q=1,en-US;q=0.8", locales), "en");
    assert.equal(negotiateLocale("en;q=0,*;q=1", locales), "ru");
    assert.equal(negotiateLocale("en;q=wrong,ru;q=0.4", locales), "ru");
  });
  it("shares explicit, cookie, localized referrer and browser priorities", () => {
    const base = {
      locales,
      explicit: "en",
      cookie: "ru",
      referer: "https://example.com/pt-BR/tree",
      acceptLanguage: "ru",
    };
    assert.equal(resolveLocale(base), "en");
    assert.equal(resolveLocale({ ...base, explicit: "missing" }), "ru");
    assert.equal(resolveLocale({ ...base, explicit: null, cookie: null }), "pt-BR");
    assert.equal(
      resolveLocale({ ...base, explicit: null, cookie: null, referer: "invalid" }),
      "ru",
    );
  });
  it("merges partial catalogues recursively and keeps nonempty base messages", () => {
    const base = { greeting: "Привет", nested: { one: "Один", two: "Два" } };
    assert.deepEqual(withFallback(base, { greeting: " ", nested: { one: "One" } }), {
      greeting: "Привет",
      nested: { one: "One", two: "Два" },
    });
    assert.deepEqual(base, { greeting: "Привет", nested: { one: "Один", two: "Два" } });
    assert.equal(messageFallback({ key: "errors.missing" }), "missing");
  });
  it("ignores prototype keys without mutating objects", () => {
    const merged = withFallback({}, JSON.parse('{"__proto__":{"polluted":"yes"},"safe":"text"}'));
    assert.deepEqual(merged, { safe: "text" });
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
  });
});
