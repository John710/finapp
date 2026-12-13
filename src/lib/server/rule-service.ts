/**
 * FinApp - the database side of the rules.
 *
 * The engine (lib/server/rule-engine.ts) decides; this loads what it needs
 * and answers the shape the routes write. Both the transaction route and
 * the importer use it, so a hand-made row and an imported one are
 * categorized the same way.
 */
import { and, asc, eq } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { schema } from "../../db/schema.ts";
import { applyRules, type RuleLike, type TxLike } from "./rule-engine.ts";

/** The active rules of one person, in the order they run. */
export async function loadRules(userId: number): Promise<RuleLike[]> {
  const rows = await db
    .select({
      id: schema.rules.id,
      name: schema.rules.name,
      conditionsOp: schema.rules.conditionsOp,
      conditions: schema.rules.conditions,
      actions: schema.rules.actions,
      priority: schema.rules.priority,
      isActive: schema.rules.isActive,
      packKey: schema.rules.packKey,
      createdAt: schema.rules.createdAt,
    })
    .from(schema.rules)
    .where(and(eq(schema.rules.userId, userId), eq(schema.rules.isActive, true)))
    .orderBy(asc(schema.rules.priority), asc(schema.rules.id));
  return rows as RuleLike[];
}

/** The ids of everything a rule may point at, so a stale one is skipped instead of failing. */
export async function knownTargets(): Promise<{
  categories: Set<number>;
  tags: Set<number>;
}> {
  const [categories, tags] = await Promise.all([
    db.select({ id: schema.categories.id }).from(schema.categories),
    db.select({ id: schema.tags.id }).from(schema.tags),
  ]);
  return {
    categories: new Set(categories.map((row) => row.id)),
    tags: new Set(tags.map((row) => row.id)),
  };
}

/**
 * The rules applied to one row, ready to be written.
 *
 * The caller passes a transaction (`{ type, amount, date, note, account_id,
 * category_id, tags }`) and gets back the patch and the ids of the rules
 * that matched. Nothing is written here: the caller owns the transaction
 * and the ordering.
 */
export async function applyRulesToTransaction(userId: number, transaction: TxLike) {
  const rules = await loadRules(userId);
  if (rules.length === 0) return { patch: {}, matchedRuleIds: [] };
  const known = await knownTargets();
  return applyRules(rules, transaction, { known });
}
