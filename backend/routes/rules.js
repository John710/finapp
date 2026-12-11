import { getUserLang, errorBody } from '../services/i18n.js'
import {
  RULE_ACTIONS,
  RULE_FIELDS,
  RULE_OPS,
  applyRules,
  compilePattern,
} from '../services/rule-engine.js'
import { RULE_COLUMNS, knownTargets } from '../services/rule-service.js'
import { getPack, listPacks, packRules } from '../services/rule-packs.js'

/**
 * FinApp - the auto-categorization rules.
 *
 * A rule is stored as data (conditions and actions as JSON) and evaluated by the pure engine in
 * services/rule-engine.js. This file is the boundary: it validates what arrives, loads the rows,
 * and answers in the shape the interface uses.
 *
 * A rule is private to its author - `user_id` is in every query - because it encodes how that
 * person's bank writes its rows.
 */

const MAX_RULES = 200
const MAX_CONDITIONS = 12
const MAX_ACTIONS = 12
const NUMERIC_FIELDS = ['amount', 'account_id', 'category_id']
const TEXT_ONLY_OPS = [
  'contains',
  'not_contains',
  'starts_with',
  'ends_with',
  'regex',
]
const NOTE_OPS = ['set_note', 'append_note']
const ID_OPS = ['set_category', 'add_tag']
const MAX_NOTE = 1000

function asInt(value) {
  const parsed = typeof value === 'string' ? Number(value) : value
  return Number.isInteger(parsed) ? parsed : null
}

/**
 * One rule from the request body, or an error message to answer with.
 *
 * `partial` is for PATCH: only the fields that arrived are checked. A preview sends a rule that
 * has no name yet, so `name` is optional there too.
 */
function validateRule(
  body,
  lang,
  { partial = false, requireName = true } = {},
) {
  if (!body || typeof body !== 'object')
    return errorBody('errors.bad_request', {}, lang)
  const out = {}

  if (body.name !== undefined || (!partial && requireName)) {
    const name = String(body.name ?? '').trim()
    if (!name) return errorBody('errors.rule_name_required', {}, lang)
    if (name.length > 120)
      return errorBody('errors.rule_name_required', {}, lang)
    out.name = name
  }

  if (body.conditions_op !== undefined) {
    if (body.conditions_op !== 'and' && body.conditions_op !== 'or') {
      return errorBody('errors.rule_invalid_condition', {}, lang)
    }
    out.conditions_op = body.conditions_op
  }

  if (body.conditions !== undefined) {
    const conditions = Array.isArray(body.conditions) ? body.conditions : null
    if (
      !conditions ||
      conditions.length === 0 ||
      conditions.length > MAX_CONDITIONS
    ) {
      return errorBody('errors.rule_conditions_required', {}, lang)
    }
    const checked = []
    for (const condition of conditions) {
      const field = String(condition?.field ?? '')
      const op = String(condition?.op ?? '')
      if (!RULE_FIELDS.includes(field) || !RULE_OPS.includes(op)) {
        return errorBody('errors.rule_invalid_condition', {}, lang)
      }
      if (NUMERIC_FIELDS.includes(field) && TEXT_ONLY_OPS.includes(op)) {
        return errorBody('errors.rule_invalid_condition', {}, lang)
      }
      let value = condition?.value
      if (NUMERIC_FIELDS.includes(field) && field !== 'date') {
        const number = typeof value === 'string' ? Number(value) : value
        if (typeof number !== 'number' || !Number.isFinite(number)) {
          return errorBody('errors.rule_invalid_condition', {}, lang)
        }
        value = number
      } else {
        value = String(value ?? '').trim()
        if (!value) return errorBody('errors.rule_invalid_condition', {}, lang)
      }
      if (op === 'regex') {
        try {
          compilePattern(value)
        } catch {
          return errorBody('errors.rule_pattern_invalid', {}, lang)
        }
      }
      checked.push({ field, op, value })
    }
    out.conditions = checked
  } else if (!partial && requireName) {
    return errorBody('errors.rule_conditions_required', {}, lang)
  }

  if (body.actions !== undefined) {
    const actions = Array.isArray(body.actions) ? body.actions : null
    if (!actions || actions.length === 0 || actions.length > MAX_ACTIONS) {
      return errorBody('errors.rule_actions_required', {}, lang)
    }
    const checked = []
    for (const action of actions) {
      const op = String(action?.op ?? '')
      if (!RULE_ACTIONS.includes(op))
        return errorBody('errors.rule_invalid_action', {}, lang)
      if (ID_OPS.includes(op)) {
        const id = asInt(action?.value)
        if (id === null || id <= 0)
          return errorBody('errors.rule_invalid_action', {}, lang)
        checked.push({ op, value: id })
        continue
      }
      if (NOTE_OPS.includes(op)) {
        const text = String(action?.value ?? '').trim()
        if (!text || text.length > MAX_NOTE) {
          return errorBody('errors.rule_invalid_action', {}, lang)
        }
        checked.push({ op, value: text })
        continue
      }
      return errorBody('errors.rule_invalid_action', {}, lang)
    }
    out.actions = checked
  } else if (!partial && requireName) {
    return errorBody('errors.rule_actions_required', {}, lang)
  }

  if (body.priority !== undefined) {
    const priority = asInt(body.priority)
    if (priority === null || priority < 0 || priority > 9999) {
      return errorBody('errors.bad_request', {}, lang)
    }
    out.priority = priority
  }

  if (body.is_active !== undefined) {
    if (typeof body.is_active !== 'boolean')
      return errorBody('errors.bad_request', {}, lang)
    out.is_active = body.is_active
  }

  return { rule: out }
}

async function rulesRoutes(fastify) {
  fastify.get('/rules', async (request) => {
    const { rows } = await fastify.db.query(
      `SELECT ${RULE_COLUMNS} FROM rules WHERE user_id = $1 ORDER BY priority, id`,
      [request.user.userId],
    )
    return rows
  })

  fastify.post('/rules', async (request, reply) => {
    const userId = request.user.userId
    const lang = await getUserLang(fastify.db, userId)
    const { rule, error } = validateRule(request.body, lang)
    if (error) {
      reply.code(400)
      return { error }
    }

    const { rows: countRows } = await fastify.db.query(
      'SELECT COUNT(*)::int AS count FROM rules WHERE user_id = $1',
      [userId],
    )
    if (countRows[0].count >= MAX_RULES) {
      reply.code(400)
      return errorBody('errors.rule_limit', { max: MAX_RULES }, lang)
    }

    const { rows } = await fastify.db.query(
      `INSERT INTO rules (user_id, name, conditions_op, conditions, actions, priority, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING ${RULE_COLUMNS}`,
      [
        userId,
        rule.name,
        rule.conditions_op ?? 'and',
        JSON.stringify(rule.conditions),
        JSON.stringify(rule.actions),
        rule.priority ?? 100,
        rule.is_active ?? true,
      ],
    )
    reply.code(201)
    return rows[0]
  })

  fastify.patch('/rules/:id', async (request, reply) => {
    const userId = request.user.userId
    const id = Number(request.params.id)
    const lang = await getUserLang(fastify.db, userId)
    const { rule, error } = validateRule(request.body, lang, {
      partial: true,
      requireName: false,
    })
    if (error) {
      reply.code(400)
      return { error }
    }

    const fields = []
    const values = []
    const put = (column, value) => {
      values.push(value)
      fields.push(`${column} = $${values.length}`)
    }
    if (rule.name !== undefined) put('name', rule.name)
    if (rule.conditions_op !== undefined)
      put('conditions_op', rule.conditions_op)
    if (rule.conditions !== undefined)
      put('conditions', JSON.stringify(rule.conditions))
    if (rule.actions !== undefined) put('actions', JSON.stringify(rule.actions))
    if (rule.priority !== undefined) put('priority', rule.priority)
    if (rule.is_active !== undefined) put('is_active', rule.is_active)

    if (fields.length === 0) {
      reply.code(400)
      return errorBody('errors.no_fields_to_update', {}, lang)
    }

    values.push(id, userId)
    const { rows } = await fastify.db.query(
      `UPDATE rules SET ${fields.join(', ')}, updated_at = now()
       WHERE id = $${values.length - 1} AND user_id = $${values.length}
       RETURNING ${RULE_COLUMNS}`,
      values,
    )
    if (rows.length === 0) {
      reply.code(404)
      return errorBody('errors.rule_not_found', {}, lang)
    }
    return rows[0]
  })

  fastify.delete('/rules/:id', async (request, reply) => {
    const userId = request.user.userId
    const id = Number(request.params.id)
    const { rowCount } = await fastify.db.query(
      'DELETE FROM rules WHERE id = $1 AND user_id = $2',
      [id, userId],
    )
    if (rowCount === 0) {
      const lang = await getUserLang(fastify.db, userId)
      reply.code(404)
      return errorBody('errors.rule_not_found', {}, lang)
    }
    return { success: true }
  })

  // "What would this rule do to this row?" - the interface's check box. Nothing is written.
  fastify.post('/rules/preview', async (request, reply) => {
    const userId = request.user.userId
    const lang = await getUserLang(fastify.db, userId)
    const body = request.body ?? {}
    const { rule, error } = validateRule(body.rule, lang, {
      partial: false,
      requireName: false,
    })
    if (error) {
      reply.code(400)
      return { error }
    }
    const transaction = body.transaction
    if (!transaction || typeof transaction !== 'object') {
      reply.code(400)
      return errorBody('errors.bad_request', {}, lang)
    }

    const known = await knownTargets(fastify.db, userId)
    const { patch, matchedRuleIds } = applyRules(
      [
        {
          id: 0,
          priority: rule.priority ?? 100,
          conditions_op: rule.conditions_op ?? 'and',
          conditions: rule.conditions ?? [],
          actions: rule.actions ?? [],
        },
      ],
      {
        type: transaction.type ?? 'expense',
        amount: Number(transaction.amount) || 0,
        date: transaction.date ?? '',
        note: transaction.note ?? '',
        account_id: asInt(transaction.account_id),
        category_id: asInt(transaction.category_id),
        tags: [],
      },
      { known },
    )

    return {
      matches: matchedRuleIds.length > 0,
      result: {
        category_id: patch.category_id ?? null,
        note: patch.note ?? String(transaction.note ?? ''),
        tags: patch.tags ?? [],
      },
    }
  })

  fastify.get('/rules/packs', async (request) => {
    const userId = request.user.userId
    const lang = await getUserLang(fastify.db, userId)
    const { rows } = await fastify.db.query(
      'SELECT DISTINCT pack_key FROM rules WHERE user_id = $1 AND pack_key IS NOT NULL',
      [userId],
    )
    const installed = new Set(rows.map((row) => row.pack_key))
    return listPacks(lang).map((pack) => ({
      ...pack,
      installed: installed.has(pack.key),
    }))
  })

  fastify.get('/rules/packs/:key', async (request, reply) => {
    const lang = await getUserLang(fastify.db, request.user.userId)
    const rules = packRules(request.params.key)
    if (!rules) {
      reply.code(404)
      return errorBody('errors.rule_pack_not_found', {}, lang)
    }
    return rules
  })

  fastify.post('/rules/packs/:key/install', async (request, reply) => {
    const userId = request.user.userId
    const lang = await getUserLang(fastify.db, userId)
    const pack = getPack(request.params.key)
    if (!pack) {
      reply.code(404)
      return errorBody('errors.rule_pack_not_found', {}, lang)
    }

    const client = await fastify.db.connect()
    try {
      await client.query('BEGIN')

      // Categories are global and only an administrator may create one; everybody
      // else maps the pack onto what already exists and is told what is missing.
      const { rows: userRows } = await client.query(
        'SELECT role FROM users WHERE id = $1',
        [userId],
      )
      const isAdmin = userRows[0]?.role === 'admin'

      const byName = new Map()
      const { rows: categoryRows } = await client.query(
        'SELECT id, name FROM categories',
      )
      for (const row of categoryRows) byName.set(row.name.toLowerCase(), row.id)

      const missing = new Set()
      const resolve = async (name) => {
        const key = String(name).toLowerCase()
        if (byName.has(key)) return byName.get(key)
        const meta = pack.categories.find(
          (entry) => String(entry.name).toLowerCase() === key,
        )
        if (!isAdmin || !meta) {
          missing.add(String(name))
          return null
        }
        const { rows } = await client.query(
          `INSERT INTO categories (name, type, color, icon)
           VALUES ($1, $2, $3, $4) RETURNING id`,
          [
            meta.name,
            meta.type === 'income' ? 'income' : 'expense',
            meta.color ?? null,
            meta.icon ?? null,
          ],
        )
        byName.set(key, rows[0].id)
        return rows[0].id
      }

      let created = 0
      for (const rule of pack.rules) {
        const actions = []
        let usable = true
        for (const action of Array.isArray(rule.actions) ? rule.actions : []) {
          if (action?.op === 'set_category') {
            const categoryId = await resolve(action.value)
            if (categoryId === null) {
              usable = false
              break
            }
            actions.push({ op: 'set_category', value: categoryId })
            continue
          }
          actions.push(action)
        }
        if (!usable || actions.length === 0) continue

        await client.query(
          `INSERT INTO rules (user_id, name, conditions_op, conditions, actions, priority, is_active, pack_key)
           VALUES ($1, $2, $3, $4, $5, $6, true, $7)`,
          [
            userId,
            String(rule.name ?? pack.key).slice(0, 120),
            rule.conditions_op === 'or' ? 'or' : 'and',
            JSON.stringify(
              Array.isArray(rule.conditions) ? rule.conditions : [],
            ),
            JSON.stringify(actions),
            Number.isInteger(rule.priority) ? rule.priority : 100,
            pack.key,
          ],
        )
        created += 1
      }

      await client.query('COMMIT')
      return { created, missingCategories: Array.from(missing) }
    } catch (err) {
      await client.query('ROLLBACK')
      throw err
    } finally {
      client.release()
    }
  })
}

export default rulesRoutes
