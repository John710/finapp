/**
 * FinApp web — the translation files must carry the same keys.
 *
 * Every human-readable string lives in src/locales/*.json. The catalogues must
 * have exactly the same keys and no empty values, so a language never shows a
 * blank label. The languages come from the files in the folder — the same list
 * the application bundles — so a new language is checked by dropping its file
 * in. Run it with `npm run test:i18n`. No dependencies on purpose.
 */

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const localesDir = join(root, "src", "locales");
const locales = readdirSync(localesDir)
  .filter((file) => file.endsWith(".json"))
  .map((file) => file.slice(0, -".json".length))
  .sort();

/** Turns nested objects into a flat map: { "import.title": "Import", ... }. */
function flatten(node, prefix = "", out = {}) {
  for (const [key, value] of Object.entries(node)) {
    const full = prefix ? `${prefix}.${key}` : key;
    if (value !== null && typeof value === "object") {
      flatten(value, full, out);
    } else {
      out[full] = value;
    }
  }
  return out;
}

const catalogues = Object.fromEntries(
  locales.map((locale) => {
    const text = readFileSync(join(localesDir, `${locale}.json`), "utf8");
    return [locale, flatten(JSON.parse(text))];
  }),
);

const problems = [];
const [base, ...others] = locales;
for (const locale of others) {
  for (const key of Object.keys(catalogues[base])) {
    if (!(key in catalogues[locale])) problems.push(`${locale}: missing key "${key}"`);
  }
  for (const key of Object.keys(catalogues[locale])) {
    if (!(key in catalogues[base])) problems.push(`${locale}: extra key "${key}"`);
  }
}
for (const locale of locales) {
  for (const [key, value] of Object.entries(catalogues[locale])) {
    if (typeof value !== "string" || value.trim() === "") {
      problems.push(`${locale}: empty or non-text value at "${key}"`);
    }
  }
}

if (problems.length > 0) {
  console.error(`[i18n] ${problems.length} problem(s):`);
  for (const problem of problems) console.error(`  ${problem}`);
  process.exit(1);
}

console.log(
  `messages: ${locales.join(", ")} - ${Object.keys(catalogues[base]).length} keys, no gaps`,
);
