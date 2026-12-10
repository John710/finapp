/**
 * FinApp web — the translation files must carry the same keys.
 *
 * `en.json` and `ru.json` are the same tree of strings in two languages, so a key added to one and
 * forgotten in the other is a bug that only shows up as a raw key in the interface. This script
 * fails the build when the two trees differ.
 */

import { readFileSync } from "node:fs";

const LOCALES = ["en", "ru"];

/** Every path of the tree, so a nested object is compared leaf by leaf. */
function keysOf(value, prefix = "") {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return [prefix];
  return Object.entries(value).flatMap(([key, child]) =>
    keysOf(child, prefix ? `${prefix}.${key}` : key),
  );
}

const trees = LOCALES.map((locale) => {
  const path = new URL(`../src/locales/${locale}.json`, import.meta.url);
  return { locale, keys: new Set(keysOf(JSON.parse(readFileSync(path, "utf8")))) };
});

const [base, ...others] = trees;
let failed = false;

for (const other of others) {
  const missing = [...base.keys].filter((key) => !other.keys.has(key));
  const extra = [...other.keys].filter((key) => !base.keys.has(key));
  if (missing.length === 0 && extra.length === 0) continue;
  failed = true;
  console.error(`[i18n] ${other.locale}.json differs from ${base.locale}.json`);
  for (const key of missing) console.error(`  missing: ${key}`);
  for (const key of extra) console.error(`  extra:   ${key}`);
}

if (failed) process.exit(1);

console.log(`[i18n] ${base.keys.size} keys, ${LOCALES.join(" and ")} match`);
