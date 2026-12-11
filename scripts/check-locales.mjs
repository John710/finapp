/**
 * FinApp — the translation files must carry the same keys.
 *
 * Two catalogues are checked the same way: the web one in src/locales/*.json
 * and the server one in messages/*.json (API error bodies). Every catalogue
 * must have exactly the same keys in every language and no empty values, so
 * a language never shows a blank label. The languages come from the files in
 * each folder — the same list the application bundles — so a new language is
 * checked by dropping its file in. Run it with `npm run test:i18n`. No
 * dependencies on purpose.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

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

const problems = [];
const summaries = [];

for (const dirName of ["src/locales", "messages"]) {
  const dir = join(root, ...dirName.split("/"));
  if (!existsSync(dir)) continue;
  const locales = readdirSync(dir)
    .filter((file) => file.endsWith(".json"))
    .map((file) => file.slice(0, -".json".length))
    .sort();
  const catalogues = Object.fromEntries(
    locales.map((locale) => {
      const text = readFileSync(join(dir, `${locale}.json`), "utf8");
      return [locale, flatten(JSON.parse(text))];
    }),
  );
  const [base, ...others] = locales;
  for (const locale of others) {
    for (const key of Object.keys(catalogues[base])) {
      if (!(key in catalogues[locale])) problems.push(`${dirName}/${locale}: missing key "${key}"`);
    }
    for (const key of Object.keys(catalogues[locale])) {
      if (!(key in catalogues[base])) problems.push(`${dirName}/${locale}: extra key "${key}"`);
    }
  }
  for (const locale of locales) {
    for (const [key, value] of Object.entries(catalogues[locale])) {
      if (typeof value !== "string" || value.trim() === "") {
        problems.push(`${dirName}/${locale}: empty or non-text value at "${key}"`);
      }
    }
  }
  summaries.push(
    `${dirName}: ${locales.join(", ")} - ${Object.keys(catalogues[base]).length} keys, no gaps`,
  );
}

if (problems.length > 0) {
  console.error(`[i18n] ${problems.length} problem(s):`);
  for (const problem of problems) console.error(`  ${problem}`);
  process.exit(1);
}

for (const summary of summaries) console.log(summary);
