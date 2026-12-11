import Decimal from 'decimal.js'
import { loadRates, convertAmountDecimal } from '../services/currency.js'
import { paidInDebtCurrency } from '../services/debt-payments.js'
import {
  projectGoal,
  monthIndex,
  monthKeyOf,
} from '../services/goal-projection.js'
import { getUserLang, errorBody } from '../services/i18n.js'

// Savings goals (ADR 0003): a goal is its own record tracking a target amount
// manually, by an account balance, or by what has been paid off a debt. The
// projection is computed on read from the ledger history, never stored.

const HISTORY_MONTHS = 12

function money(decimal) {
  return decimal.toDecimalPlaces(2).toNumber()
}

function normalizeDate(value) {
  if (!value) return null
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  return String(value).slice(0, 10)
}

// The YYYY-MM keys from one month to another, inclusive.
function monthRange(startKey, endKey) {
  const out = []
  for (
    let i = monthIndex(`${startKey}-01`), end = monthIndex(`${endKey}-01`);
    i <= end;
    i++
  ) {
    const year = Math.floor(i / 12)
    const month = (i % 12) + 1
    out.push(`${year}-${String(month).padStart(2, '0')}`)
  }
  return out
}

function convertOrRaw(amount, from, to, rates, log, what) {
  const converted = convertAmountDecimal(amount, from, to, rates)
  if (converted === null) {
    log.warn(`Goal conversion failed: ${from} -> ${to} for ${what}`)
    return new Decimal(amount)
  }
  return converted
}

async function ownedAccount(db, userId, id) {
  const r = await db.query(
    'SELECT id, name, currency, balance::text AS balance FROM accounts WHERE id = $1 AND user_id = $2',
    [id, userId],
  )
  return r.rows[0] || null
}

async function ownedDebt(db, userId, id) {
  const r = await db.query(
    'SELECT id, name, amount::text AS amount, currency FROM debts WHERE id = $1 AND user_id = $2',
    [id, userId],
  )
  return r.rows[0] || null
}

// Resolves the tracking link of a goal write. Returns { account, debt } or
// { error: [status, localeKey] }.
async function resolveTracking(db, userId, trackingType, accountId, debtId) {
  if (trackingType === 'account') {
    if (!accountId) return { error: [400, 'errors.goal_link_required'] }
    const account = await ownedAccount(db, userId, accountId)
    if (!account) return { error: [404, 'errors.account_not_found'] }
    return { account, debt: null }
  }
  if (trackingType === 'debt') {
    if (!debtId) return { error: [400, 'errors.goal_link_required'] }
    const debt = await ownedDebt(db, userId, debtId)
    if (!debt) return { error: [404, 'errors.debt_not_found'] }
    return { account: null, debt }
  }
  return { account: null, debt: null }
}

// Everything the computed fields need, fetched in a handful of queries for
// the whole list (the budgets pattern): rates, today, linked accounts and
// debts, debt payments, and the linked accounts' monthly ledger movement.
async function loadContext(db, userId, goals, log) {
  const rates = await loadRates(db)
  const todayRes = await db.query('SELECT CURRENT_DATE::text AS today')
  const today =
    normalizeDate(todayRes.rows[0]?.today) ||
    new Date().toISOString().slice(0, 10)

  const accountIds = [
    ...new Set(
      goals
        .filter((g) => g.tracking_type === 'account' && g.account_id)
        .map((g) => g.account_id),
    ),
  ]
  const debtIds = [
    ...new Set(
      goals
        .filter((g) => g.tracking_type === 'debt' && g.debt_id)
        .map((g) => g.debt_id),
    ),
  ]

  const accountsById = new Map()
  const debtsById = new Map()
  const paymentsByDebt = new Map()
  const netsByAccount = new Map()

  const jobs = []
  if (accountIds.length > 0) {
    jobs.push(
      db
        .query(
          'SELECT id, name, currency, balance::text AS balance FROM accounts WHERE id = ANY($1) AND user_id = $2',
          [accountIds, userId],
        )
        .then((r) => {
          for (const row of r.rows) accountsById.set(row.id, row)
        }),
    )
    const accountGoals = goals.filter(
      (g) => g.tracking_type === 'account' && g.account_id,
    )
    const earliest = accountGoals.map((g) => g.created_month).sort()[0]
    jobs.push(
      db
        .query(
          `SELECT t.account_id, to_char(date_trunc('month', t.date), 'YYYY-MM') AS month,
                  SUM(CASE t.type WHEN 'income' THEN t.amount WHEN 'expense' THEN -t.amount WHEN 'transfer' THEN -t.amount ELSE 0 END) AS net
           FROM transactions t
           WHERE t.account_id = ANY($1) AND t.user_id = $2 AND t.parent_id IS NULL AND t.date >= $3
           GROUP BY t.account_id, date_trunc('month', t.date)`,
          [accountIds, userId, `${earliest}-01`],
        )
        .then((r) => {
          for (const row of r.rows) {
            if (!netsByAccount.has(row.account_id)) {
              netsByAccount.set(row.account_id, new Map())
            }
            netsByAccount
              .get(row.account_id)
              .set(row.month, new Decimal(row.net || 0))
          }
        }),
    )
  }
  if (debtIds.length > 0) {
    jobs.push(
      db
        .query(
          'SELECT id, name, amount::text AS amount, currency FROM debts WHERE id = ANY($1) AND user_id = $2',
          [debtIds, userId],
        )
        .then((r) => {
          for (const row of r.rows) debtsById.set(row.id, row)
        }),
    )
    jobs.push(
      db
        .query(
          `SELECT p.debt_id, p.id, p.amount::text AS amount, p.currency,
                  to_char(p.created_at, 'YYYY-MM') AS pay_month
           FROM debt_payments p WHERE p.debt_id = ANY($1)`,
          [debtIds],
        )
        .then((r) => {
          for (const row of r.rows) {
            if (!paymentsByDebt.has(row.debt_id))
              paymentsByDebt.set(row.debt_id, [])
            paymentsByDebt.get(row.debt_id).push(row)
          }
        }),
    )
  }
  await Promise.all(jobs)

  return {
    rates,
    today,
    accountsById,
    debtsById,
    paymentsByDebt,
    netsByAccount,
    log,
  }
}

// Month-to-month changes of a value series, for the projection pace.
function seriesDeltas(series) {
  const out = []
  for (let i = 1; i < series.length; i++) {
    out.push(series[i].amount.minus(series[i - 1].amount).toNumber())
  }
  return out
}

// The API shape of one goal: the stored row plus the computed current amount,
// progress, projection and the monthly history (last 12 months).
function goalView(goal, ctx) {
  const { rates, today, log } = ctx
  const currency = goal.currency || 'USD'
  const target = new Decimal(goal.target_amount || 0)
  const initial = new Decimal(goal.initial_amount || 0)
  const currentMonth = monthKeyOf(today)
  let current = initial
  let series
  let accountName = null
  let debtName = null

  if (
    goal.tracking_type === 'account' &&
    goal.account_id &&
    ctx.accountsById.has(goal.account_id)
  ) {
    const account = ctx.accountsById.get(goal.account_id)
    accountName = account.name
    current = convertOrRaw(
      new Decimal(account.balance || 0),
      account.currency,
      currency,
      rates,
      log,
      `account ${account.id}`,
    )
    const nets = ctx.netsByAccount.get(goal.account_id) || new Map()
    let value = initial
    series = monthRange(goal.created_month, currentMonth).map((month) => {
      const net = nets.get(month)
      if (net) {
        value = value.plus(
          convertOrRaw(
            net,
            account.currency,
            currency,
            rates,
            log,
            `account ${account.id}`,
          ),
        )
      }
      return { month, amount: value }
    })
  } else if (
    goal.tracking_type === 'debt' &&
    goal.debt_id &&
    ctx.debtsById.has(goal.debt_id)
  ) {
    const debt = ctx.debtsById.get(goal.debt_id)
    debtName = debt.name
    const payments = ctx.paymentsByDebt.get(goal.debt_id) || []
    current = paidInDebtCurrency(payments, currency, rates, (p, pCurrency) => {
      log.warn(
        `Goal debt payment conversion failed: ${pCurrency} -> ${currency} for payment ${p.id}`,
      )
    })
    // Cumulative paid-off by month-end, from the goal's creation month on.
    const paidByMonth = new Map()
    let beforeCreation = new Decimal(0)
    for (const p of payments) {
      const converted = convertOrRaw(
        new Decimal(p.amount),
        p.currency,
        currency,
        rates,
        log,
        `payment ${p.id}`,
      )
      if (p.pay_month < goal.created_month) {
        beforeCreation = beforeCreation.plus(converted)
      } else {
        paidByMonth.set(
          p.pay_month,
          (paidByMonth.get(p.pay_month) || new Decimal(0)).plus(converted),
        )
      }
    }
    let value = beforeCreation
    series = monthRange(goal.created_month, currentMonth).map((month) => {
      const paid = paidByMonth.get(month)
      if (paid) value = value.plus(paid)
      return { month, amount: value }
    })
  } else {
    // Manual (or a link whose account/debt was deleted): the typed starting
    // amount is the current value, and there is no movement to project from.
    series =
      goal.created_month === currentMonth
        ? [{ month: currentMonth, amount: initial }]
        : [
            { month: goal.created_month, amount: initial },
            { month: currentMonth, amount: initial },
          ]
  }

  const movements = goal.tracking_type === 'manual' ? [] : seriesDeltas(series)
  const projection = projectGoal({
    current: current.toNumber(),
    target: target.toNumber(),
    movements,
    targetDate: normalizeDate(goal.target_date),
    today,
  })
  const progress = target.gt(0)
    ? Math.round(current.div(target).times(100).toNumber())
    : 0

  return {
    ...goal,
    current_amount: money(current),
    progress,
    pace: projection.pace,
    projected_date: projection.projectedDate,
    monthly_needed: projection.monthlyNeeded,
    remaining_amount: money(new Decimal(projection.remaining)),
    reached: projection.reached,
    history: series.slice(-HISTORY_MONTHS).map((point) => ({
      month: point.month,
      amount: money(point.amount),
    })),
    account_name: accountName,
    debt_name: debtName,
  }
}

const goalBodySchema = {
  type: 'object',
  properties: {
    name: { type: 'string', minLength: 1, maxLength: 100 },
    target_amount: { type: 'number', exclusiveMinimum: 0, maximum: 1e12 },
    initial_amount: { type: 'number', minimum: 0, maximum: 1e12 },
    currency: { type: 'string', maxLength: 10 },
    target_date: { type: ['string', 'null'], format: 'date' },
    tracking_type: { type: 'string', enum: ['manual', 'account', 'debt'] },
    account_id: { type: ['integer', 'null'], minimum: 1 },
    debt_id: { type: ['integer', 'null'], minimum: 1 },
    archived: { type: 'boolean' },
  },
}

async function goalRoutes(fastify, opts) {
  // List own goals (archived excluded unless asked) with computed progress
  fastify.get(
    '/goals',
    {
      schema: {
        querystring: {
          type: 'object',
          properties: {
            includeArchived: {
              type: 'string',
              enum: ['0', '1', 'true', 'false'],
            },
          },
        },
      },
    },
    async (request) => {
      const userId = request.user.userId
      const includeArchived =
        request.query.includeArchived === '1' ||
        request.query.includeArchived === 'true'
      const goalsRes = await fastify.db.query(
        `SELECT g.*, to_char(g.created_at, 'YYYY-MM') AS created_month
         FROM goals g
         WHERE g.user_id = $1 AND ($2 OR g.archived_at IS NULL)
         ORDER BY g.archived_at NULLS FIRST, g.created_at DESC`,
        [userId, includeArchived],
      )
      const goals = goalsRes.rows
      if (goals.length === 0) return []
      const ctx = await loadContext(fastify.db, userId, goals, fastify.log)
      return goals.map((g) => goalView(g, ctx))
    },
  )

  // Create
  fastify.post(
    '/goals',
    {
      schema: {
        body: {
          ...goalBodySchema,
          required: ['name', 'target_amount'],
        },
      },
    },
    async (request, reply) => {
      const userId = request.user.userId
      const lang = await getUserLang(fastify.db, userId)
      const body = request.body
      const trackingType = body.tracking_type || 'manual'
      const link = await resolveTracking(
        fastify.db,
        userId,
        trackingType,
        body.account_id || null,
        body.debt_id || null,
      )
      if (link.error) {
        reply.code(link.error[0])
        return errorBody(link.error[1], {}, lang)
      }
      const initialAmount =
        body.initial_amount ??
        (link.account ? Number(link.account.balance || 0) : 0)
      const currency =
        body.currency || link.account?.currency || link.debt?.currency || 'USD'
      const result = await fastify.db.query(
        `INSERT INTO goals (user_id, name, target_amount, initial_amount, currency, target_date, tracking_type, account_id, debt_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING *, to_char(created_at, 'YYYY-MM') AS created_month`,
        [
          userId,
          body.name,
          body.target_amount,
          initialAmount,
          currency,
          body.target_date || null,
          trackingType,
          link.account ? link.account.id : null,
          link.debt ? link.debt.id : null,
        ],
      )
      const goal = result.rows[0]
      const ctx = await loadContext(fastify.db, userId, [goal], fastify.log)
      reply.code(201)
      return goalView(goal, ctx)
    },
  )

  // Update
  fastify.put(
    '/goals/:id',
    {
      schema: {
        params: {
          type: 'object',
          required: ['id'],
          properties: { id: { type: 'integer', minimum: 1 } },
        },
        body: goalBodySchema,
      },
    },
    async (request, reply) => {
      const userId = request.user.userId
      const lang = await getUserLang(fastify.db, userId)
      const { id } = request.params
      const body = request.body
      const existingRes = await fastify.db.query(
        `SELECT g.*, to_char(g.created_at, 'YYYY-MM') AS created_month
         FROM goals g WHERE g.id = $1 AND g.user_id = $2`,
        [id, userId],
      )
      const existing = existingRes.rows[0]
      if (!existing) {
        reply.code(404)
        return errorBody('errors.goal_not_found', {}, lang)
      }
      const trackingType = body.tracking_type ?? existing.tracking_type
      const link = await resolveTracking(
        fastify.db,
        userId,
        trackingType,
        body.account_id !== undefined ? body.account_id : existing.account_id,
        body.debt_id !== undefined ? body.debt_id : existing.debt_id,
      )
      if (link.error) {
        reply.code(link.error[0])
        return errorBody(link.error[1], {}, lang)
      }
      const result = await fastify.db.query(
        `UPDATE goals SET
           name = $1,
           target_amount = $2,
           initial_amount = $3,
           currency = $4,
           target_date = $5,
           tracking_type = $6,
           account_id = $7,
           debt_id = $8,
           archived_at = CASE WHEN $9::boolean IS NULL THEN archived_at WHEN $9 THEN now() ELSE NULL END,
           updated_at = now()
         WHERE id = $10 AND user_id = $11
         RETURNING *, to_char(created_at, 'YYYY-MM') AS created_month`,
        [
          body.name ?? existing.name,
          body.target_amount ?? existing.target_amount,
          body.initial_amount ?? existing.initial_amount,
          body.currency ?? existing.currency,
          body.target_date !== undefined
            ? body.target_date
            : existing.target_date,
          trackingType,
          link.account ? link.account.id : null,
          link.debt ? link.debt.id : null,
          body.archived === undefined ? null : body.archived,
          id,
          userId,
        ],
      )
      const goal = result.rows[0]
      const ctx = await loadContext(fastify.db, userId, [goal], fastify.log)
      return goalView(goal, ctx)
    },
  )

  // Archive (soft delete: the row stays, archived_at is set)
  fastify.delete(
    '/goals/:id',
    {
      schema: {
        params: {
          type: 'object',
          required: ['id'],
          properties: { id: { type: 'integer', minimum: 1 } },
        },
      },
    },
    async (request, reply) => {
      const userId = request.user.userId
      const lang = await getUserLang(fastify.db, userId)
      const { id } = request.params
      const result = await fastify.db.query(
        'UPDATE goals SET archived_at = now(), updated_at = now() WHERE id = $1 AND user_id = $2 RETURNING id',
        [id, userId],
      )
      if (result.rowCount === 0) {
        reply.code(404)
        return errorBody('errors.goal_not_found', {}, lang)
      }
      reply.code(204)
    },
  )
}

export default goalRoutes
