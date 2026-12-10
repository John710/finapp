import { applyRules } from './rule-engine.js'

/**
 * FinApp - the database side of the rules.
 *
 * The engine (services/rule-engine.js) decides; this loads what it needs and answers the shape the
 * routes write. Both the transaction route and the importer use it, so a hand-made row and an
 * imported one are categorized the same way.
 */

/** The columns the API answers with. */
export const RULE_COLUMNS =
  'id, name, conditions_op, conditions, actions, priority, is_active, pack_key, created_at'

/** The active rules of one person, in the order they run. */
export async function loadRules(db, userId) {
  const { rows } = await db.query(
    `SELECT ${RULE_COLUMNS} FROM rules WHERE user_id = $1 AND is_active = true ORDER BY priority, id`,
    [userId]
  )
  return rows
}

/** The ids of everything a rule may point at, so a stale one is skipped instead of failing. */
export async function knownTargets(db) {
  const [categories, tags] = await Promise.all([
    db.query('SELECT id FROM categories'),
    db.query('SELECT id FROM tags')
  ])
  return {
    categories: new Set(categories.rows.map((row) => row.id)),
    tags: new Set(tags.rows.map((row) => row.id))
  }
}

/**
 * The rules applied to one row, ready to be written.
 *
 * The caller passes a transaction (`{ type, amount, date, note, account_id, category_id, tags }`)
 * and gets back the patch and the ids of the rules that matched. Nothing is written here: the
 * caller owns the transaction and the ordering.
 */
export async function applyRulesToTransaction(db, userId, transaction) {
  const rules = await loadRules(db, userId)
  if (rules.length === 0) return { patch: {}, matchedRuleIds: [] }
  const known = await knownTargets(db)
  return applyRules(rules, transaction, { known })
}
