import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * FinApp - the rule packs shipped with the application.
 *
 * A pack is a JSON file in `data/rule_packs`: a starter set of rules for a country or a language,
 * mapped to the categories the application ships. Installing one copies its rules into the caller's
 * own list, so a pack is a starting point, not a subscription: nothing is overwritten later.
 *
 * In a pack a `set_category` action names a category by **name** ("Food"), not by id - an id would
 * be meaningless in a file that ships with the image. The installer resolves the name, and creates
 * the category for an administrator when the pack lists it under `categories`.
 */

const DIR = join(dirname(fileURLToPath(import.meta.url)), "rule_packs");

export interface RulePackCategory {
  name: string;
  type?: string;
  color?: string | null;
  icon?: string | null;
}

export interface RulePackRule {
  name?: string;
  conditions_op?: string;
  conditions?: unknown[];
  actions?: { op?: string; value?: unknown }[];
  priority?: unknown;
  [key: string]: unknown;
}

export interface RulePack {
  key: string;
  name: Record<string, string>;
  description: Record<string, string>;
  version: string;
  categories: RulePackCategory[];
  rules: RulePackRule[];
}

/** Every pack, in file order. Read once: the files ship with the image. */
let cache: RulePack[] | null = null;

function readAll(): RulePack[] {
  if (cache) return cache;
  const packs: RulePack[] = [];
  let files: string[] = [];
  try {
    files = readdirSync(DIR).filter((name) => name.endsWith(".json"));
  } catch {
    // A build without the data folder: no packs, no error.
    cache = packs;
    return packs;
  }
  for (const file of files.sort()) {
    try {
      const parsed = JSON.parse(readFileSync(join(DIR, file), "utf8")) as Record<string, unknown>;
      if (!parsed || typeof parsed.key !== "string" || !Array.isArray(parsed.rules)) continue;
      packs.push({
        key: parsed.key,
        name: (parsed.name as Record<string, string>) ?? {},
        description: (parsed.description as Record<string, string>) ?? {},
        version: String(parsed.version ?? "0"),
        categories: Array.isArray(parsed.categories)
          ? (parsed.categories as RulePackCategory[])
          : [],
        rules: parsed.rules as RulePackRule[],
      });
    } catch {
      // A broken pack must not take the server down; it is simply not offered.
    }
  }
  cache = packs;
  return packs;
}

/** One pack by key, or null. */
export function getPack(key: string): RulePack | null {
  return readAll().find((pack) => pack.key === key) ?? null;
}

/** The packs as the interface lists them: the texts in the reader's language. */
export function listPacks(lang = "en") {
  return readAll().map((pack) => ({
    key: pack.key,
    name: pack.name[lang] ?? pack.name.en ?? pack.key,
    description: pack.description[lang] ?? pack.description.en ?? "",
    version: pack.version,
    rules: pack.rules.length,
  }));
}

/** A pack's rules in the shape the interface previews them (categories by name). */
export function packRules(key: string) {
  const pack = getPack(key);
  if (!pack) return null;
  return pack.rules.map((rule, index) => ({
    name: rule.name ?? `#${index + 1}`,
    conditions_op: rule.conditions_op === "or" ? "or" : "and",
    conditions: Array.isArray(rule.conditions) ? rule.conditions : [],
    actions: Array.isArray(rule.actions) ? rule.actions : [],
    priority: Number.isInteger(rule.priority) ? rule.priority : 100,
  }));
}
