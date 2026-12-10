import { describe, expect, it } from 'vitest'
import rulesRoutes from '../routes/rules.js'
import { buildStubServer, TEST_USER as USER } from './helpers/stub-db.js'

// FinApp - the rules API on the stub database.
//
// The engine has its own checks; these are about the boundary: what the API refuses, that a rule
// never leaks between people, and that installing a pack maps a category name onto the real id.

const statements = (queries, re) => queries.filter(q => re.test(q.sql))

const RULE_ROW = {
  id: 5,
  name: 'Пятёрочка',
  conditions_op: 'and',
  conditions: [{ field: 'note', op: 'contains', value: 'ПЯТЁРОЧКА' }],
  actions: [{ op: 'set_category', value: 7 }],
  priority: 100,
  is_active: true,
  pack_key: null,
  created_at: '2026-05-01T10:00:00.000Z'
}

/** The language lookup every handler opens with. */
const LANG = { match: /SELECT language FROM users/, rows: () => [{ language: 'en' }] }

describe('GET /rules', () => {
  it('answers only the caller’s rules, in the order they run', async () => {
    const { app, queries } = buildStubServer(rulesRoutes, [
      { match: /FROM rules WHERE user_id = \$1 ORDER BY priority, id/, rows: () => [RULE_ROW] }
    ])
    const res = await app.inject({ method: 'GET', url: '/rules' })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual([RULE_ROW])
    const [list] = statements(queries, /FROM rules/)
    expect(list.params).toEqual([USER])
  })
})

describe('POST /rules', () => {
  function buildServer() {
    return buildStubServer(rulesRoutes, [
      LANG,
      { match: /SELECT COUNT\(\*\)::int AS count FROM rules/, rows: () => [{ count: 0 }] },
      { match: /INSERT INTO rules/, rows: () => [RULE_ROW] }
    ])
  }

  it('creates a rule and answers 201', async () => {
    const { app, queries } = buildServer()
    const res = await app.inject({
      method: 'POST',
      url: '/rules',
      payload: {
        name: 'Пятёрочка',
        conditions_op: 'and',
        conditions: [{ field: 'note', op: 'contains', value: 'ПЯТЁРОЧКА' }],
        actions: [{ op: 'set_category', value: 7 }]
      }
    })
    expect(res.statusCode).toBe(201)
    const [insert] = statements(queries, /INSERT INTO rules/)
    expect(insert.params.slice(0, 3)).toEqual([USER, 'Пятёрочка', 'and'])
    // The rule is stored as JSON, not as text.
    expect(insert.params[3]).toBe(JSON.stringify([{ field: 'note', op: 'contains', value: 'ПЯТЁРОЧКА' }]))
  })

  it('refuses a rule without conditions', async () => {
    const { app, queries } = buildServer()
    const res = await app.inject({
      method: 'POST',
      url: '/rules',
      payload: { name: 'Empty', conditions: [], actions: [{ op: 'set_category', value: 7 }] }
    })
    expect(res.statusCode).toBe(400)
    expect(statements(queries, /INSERT INTO rules/)).toHaveLength(0)
  })

  it('refuses a pattern that would match every row', async () => {
    const { app } = buildServer()
    const res = await app.inject({
      method: 'POST',
      url: '/rules',
      payload: {
        name: 'Everything',
        conditions: [{ field: 'note', op: 'regex', value: '.*' }],
        actions: [{ op: 'set_category', value: 7 }]
      }
    })
    expect(res.statusCode).toBe(400)
  })

  it('refuses a text operator on an amount', async () => {
    const { app } = buildServer()
    const res = await app.inject({
      method: 'POST',
      url: '/rules',
      payload: {
        name: 'Amount text',
        conditions: [{ field: 'amount', op: 'contains', value: '5' }],
        actions: [{ op: 'set_category', value: 7 }]
      }
    })
    expect(res.statusCode).toBe(400)
  })
})

describe('PATCH /rules/:id', () => {
  it('changes only the field that arrived and scopes it to the caller', async () => {
    const { app, queries } = buildStubServer(rulesRoutes, [
      LANG,
      { match: /UPDATE rules SET/, rows: () => [{ ...RULE_ROW, is_active: false }] }
    ])
    const res = await app.inject({
      method: 'PATCH',
      url: '/rules/5',
      payload: { is_active: false }
    })
    expect(res.statusCode).toBe(200)
    const [update] = statements(queries, /UPDATE rules SET/)
    expect(update.sql).toContain('is_active = $1')
    expect(update.params).toEqual([false, 5, USER])
  })

  it('answers 404 for a rule of somebody else', async () => {
    const { app } = buildStubServer(rulesRoutes, [LANG])
    const res = await app.inject({ method: 'PATCH', url: '/rules/99', payload: { is_active: false } })
    expect(res.statusCode).toBe(404)
  })
})

describe('POST /rules/preview', () => {
  it('says what the rule would do to a row', async () => {
    const { app } = buildStubServer(rulesRoutes, [
      LANG,
      { match: /SELECT id FROM categories/, rows: () => [{ id: 7 }] },
      { match: /SELECT id FROM tags/, rows: () => [] }
    ])
    const res = await app.inject({
      method: 'POST',
      url: '/rules/preview',
      payload: {
        rule: {
          conditions: [{ field: 'note', op: 'contains', value: 'пятерочка' }],
          actions: [{ op: 'set_category', value: 7 }]
        },
        transaction: {
          type: 'expense',
          amount: 500,
          date: '2026-05-01',
          note: 'ПЯТЁРОЧКА 123',
          account_id: 1,
          category_id: null
        }
      }
    })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({ matches: true, result: { category_id: 7 } })
  })

  it('does not promise a category that was deleted', async () => {
    const { app } = buildStubServer(rulesRoutes, [
      LANG,
      { match: /SELECT id FROM categories/, rows: () => [{ id: 9 }] },
      { match: /SELECT id FROM tags/, rows: () => [] }
    ])
    const res = await app.inject({
      method: 'POST',
      url: '/rules/preview',
      payload: {
        rule: {
          conditions: [{ field: 'note', op: 'contains', value: 'ПЯТЁРОЧКА' }],
          actions: [{ op: 'set_category', value: 7 }]
        },
        transaction: { type: 'expense', amount: 500, date: '2026-05-01', note: 'ПЯТЁРОЧКА', account_id: 1 }
      }
    })
    expect(res.json()).toMatchObject({ matches: true, result: { category_id: null } })
  })
})

describe('the packs', () => {
  const CATEGORIES = [
    'Food',
    'Transport',
    'Entertainment',
    'Utilities',
    'Clothes',
    'Health',
    'Subscriptions',
    'Salary',
    'Freelance'
  ].map((name, index) => ({ id: index + 1, name }))

  it('lists what ships with the image and whether it is installed', async () => {
    const { app } = buildStubServer(rulesRoutes, [
      LANG,
      { match: /SELECT DISTINCT pack_key FROM rules/, rows: () => [{ pack_key: 'ru' }] }
    ])
    const res = await app.inject({ method: 'GET', url: '/rules/packs' })
    expect(res.statusCode).toBe(200)
    const packs = res.json()
    expect(packs.map(pack => pack.key)).toEqual(['en', 'ru'])
    expect(packs.find(pack => pack.key === 'ru')).toMatchObject({ installed: true, rules: 11 })
    expect(packs.find(pack => pack.key === 'en')).toMatchObject({ installed: false, rules: 11 })
  })

  it('answers a pack’s rules with the category as a name', async () => {
    const { app } = buildStubServer(rulesRoutes, [LANG])
    const res = await app.inject({ method: 'GET', url: '/rules/packs/ru' })
    expect(res.statusCode).toBe(200)
    const rules = res.json()
    expect(rules).toHaveLength(11)
    expect(rules[0].actions[0].op).toBe('set_category')
    expect(typeof rules[0].actions[0].value).toBe('string')
  })

  it('installs a pack, mapping category names onto the real ids', async () => {
    const { app, queries } = buildStubServer(rulesRoutes, [
      LANG,
      { match: /SELECT role FROM users/, rows: () => [{ role: 'user' }] },
      { match: /SELECT id, name FROM categories/, rows: () => CATEGORIES }
    ])
    const res = await app.inject({ method: 'POST', url: '/rules/packs/ru/install' })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ created: 11, missingCategories: [] })

    const inserts = statements(queries, /INSERT INTO rules/)
    expect(inserts).toHaveLength(11)
    for (const insert of inserts) {
      const actions = JSON.parse(insert.params[4])
      for (const action of actions) {
        if (action.op === 'set_category') expect(typeof action.value).toBe('number')
      }
      expect(insert.params[6]).toBe('ru')
    }
  })

  it('creates no category for a person who is not an administrator', async () => {
    const { app, queries } = buildStubServer(rulesRoutes, [
      LANG,
      { match: /SELECT role FROM users/, rows: () => [{ role: 'user' }] },
      { match: /SELECT id, name FROM categories/, rows: () => [{ id: 1, name: 'Food' }] }
    ])
    const res = await app.inject({ method: 'POST', url: '/rules/packs/en/install' })
    const { created, missingCategories } = res.json()
    expect(created).toBeGreaterThan(0)
    expect(created).toBeLessThan(11)
    expect(missingCategories.length).toBeGreaterThan(0)
    expect(statements(queries, /INSERT INTO categories/)).toHaveLength(0)
  })
})
