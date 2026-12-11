import Decimal from 'decimal.js'
import {
  loadRates,
  convertAmountDecimal,
  toDisplayNumber,
} from '../services/currency.js'
import {
  loadInstallmentOccurrences,
  paidInDebtCurrency,
  remainingOnDebt,
} from '../services/debt-payments.js'
import { FLOW_TYPE_SQL } from '../services/flows.js'
import {
  loadOccurrenceFlags,
  loadVisibleRules,
} from '../services/recurring-rules.js'
import {
  mergeOccurrences,
  projectOccurrences,
  shiftDays,
} from '../services/recurring-schedule.js'
import { visibleAccountIds } from '../services/visibility.js'
import { errorBody, getUserLang } from '../services/i18n.js'

// What another app of the household (HomeHub) needs to draw a finance widget, and the one write it
// may make: adding a transaction. The caller is a personal API token, so the data is exactly what
// its owner sees in FinApp, and nothing else. Reading is the default; the write is a single,
// ordinary transaction (no transfers, no splits, no recurring rules).
//
// The token rules in plugins/auth.js already forbid the dangerous routes; these two are ordinary
// API routes, so they are reachable with a token like the rest of the finance API.

/** How far ahead the "upcoming payments" list looks. */
const HORIZON_DAYS = 60
/** The most rows each list may carry. */
const MAX_ROWS = 20

async function integrationRoutes(fastify) {
  fastify.get(
    '/integrations/summary',
    {
      schema: {
        querystring: {
          type: 'object',
          properties: {
            base_currency: { type: 'string', pattern: '^[A-Z]{3}$' },
            upcoming_limit: {
              type: 'integer',
              minimum: 1,
              maximum: MAX_ROWS,
              default: 6,
            },
            categories_limit: {
              type: 'integer',
              minimum: 1,
              maximum: MAX_ROWS,
              default: 6,
            },
          },
        },
      },
    },
    async (request) => {
      const userId = request.user.userId
      const { upcoming_limit = 6, categories_limit = 6 } = request.query

      const [rates, visible, meRes, todayRes] = await Promise.all([
        loadRates(fastify.db),
        visibleAccountIds(fastify.db, userId),
        fastify.db.query('SELECT base_currency FROM users WHERE id = $1', [
          userId,
        ]),
        fastify.db.query('SELECT CURRENT_DATE::text AS today'),
      ])
      const base_currency =
        request.query.base_currency || meRes.rows[0]?.base_currency || 'USD'
      const serverToday = todayRes.rows[0].today
      const monthStart = `${serverToday.slice(0, 7)}-01`

      const toBase = (amount, currency) => {
        if (!currency || currency === base_currency) return new Decimal(amount)
        return (
          convertAmountDecimal(amount, currency, base_currency, rates) ??
          new Decimal(amount)
        )
      }
      const display = (value) => toDisplayNumber(value, base_currency)

      const [monthTotals, accountsRes, categoriesRes, budgetsRes, debtsRes] =
        await Promise.all([
          // The current month, split children excluded: the parent carries the flow.
          fastify.db.query(
            `SELECT ${FLOW_TYPE_SQL} as type, a.currency, COALESCE(SUM(t.amount), 0) as sum
           FROM transactions t
           JOIN accounts a ON a.id = t.account_id
           WHERE t.account_id = ANY($1) AND t.parent_id IS NULL AND t.date >= $2 AND t.date <= $3
           GROUP BY 1, 2`,
            [visible, monthStart, serverToday],
          ),
          fastify.db.query(
            `SELECT a.id, a.name, a.type, a.currency, a.balance, a.color, a.icon
           FROM accounts a WHERE a.id = ANY($1) AND a.is_archived = false
           ORDER BY a.sort_order NULLS LAST, a.name`,
            [visible],
          ),
          fastify.db.query(
            `SELECT c.id, c.name, c.color, a.currency, COALESCE(SUM(t.amount), 0) as sum
           FROM transactions t
           JOIN accounts a ON a.id = t.account_id
           JOIN categories c ON c.id = t.category_id
           WHERE t.account_id = ANY($1) AND t.parent_id IS NULL AND t.date >= $2 AND t.date <= $3
             AND ${FLOW_TYPE_SQL} = 'expense'
           GROUP BY c.id, c.name, c.color, a.currency
           ORDER BY SUM(t.amount) DESC`,
            [visible, monthStart, serverToday],
          ),
          fastify.db.query(
            `SELECT b.id, b.amount as limit_amount, b.period, c.name as category_name, c.color as category_color
           FROM budgets b LEFT JOIN categories c ON c.id = b.category_id
           WHERE b.user_id = $1`,
            [userId],
          ),
          fastify.db.query(
            `SELECT d.id, d.name, d.type, d.amount, d.currency, d.status, d.due_date
           FROM debts d WHERE d.user_id = $1 AND d.status <> 'paid'
           ORDER BY d.due_date NULLS LAST`,
            [userId],
          ),
        ])

      let income = new Decimal(0)
      let expense = new Decimal(0)
      for (const row of monthTotals.rows) {
        const value = toBase(row.sum, row.currency)
        if (row.type === 'income') income = income.plus(value)
        else if (row.type === 'expense') expense = expense.plus(value)
      }

      let total = new Decimal(0)
      const accounts = accountsRes.rows.map((account) => {
        const balance = toBase(account.balance, account.currency)
        total = total.plus(balance)
        return {
          id: account.id,
          name: account.name,
          type: account.type,
          // The balance is converted to the base currency, so that is the currency it is in.
          currency: base_currency,
          balance: display(balance),
          native_currency: account.currency,
          color: account.color,
          icon: account.icon,
        }
      })

      const categoryTotals = new Map()
      for (const row of categoriesRes.rows) {
        const current = categoryTotals.get(row.id) ?? {
          id: row.id,
          name: row.name,
          color: row.color,
          amount: new Decimal(0),
        }
        current.amount = current.amount.plus(toBase(row.sum, row.currency))
        categoryTotals.set(row.id, current)
      }
      const topCategories = [...categoryTotals.values()]
        .sort((a, b) => b.amount.comparedTo(a.amount))
        .slice(0, categories_limit)
        .map((category) => ({
          id: category.id,
          name: category.name,
          color: category.color,
          amount: display(category.amount),
        }))

      // Budgets: what was spent in the current month against each limit.
      const budgets = []
      if (budgetsRes.rows.length > 0) {
        const spentRes = await fastify.db.query(
          `SELECT t.category_id, a.currency, COALESCE(SUM(t.amount), 0) as sum
           FROM transactions t
           JOIN accounts a ON a.id = t.account_id
           WHERE t.account_id = ANY($1) AND t.parent_id IS NULL AND t.date >= $2 AND t.date <= $3
             AND t.category_id IS NOT NULL AND ${FLOW_TYPE_SQL} = 'expense'
           GROUP BY t.category_id, a.currency`,
          [visible, monthStart, serverToday],
        )
        const spentByCategory = new Map()
        for (const row of spentRes.rows) {
          const current = spentByCategory.get(row.category_id) ?? new Decimal(0)
          spentByCategory.set(
            row.category_id,
            current.plus(toBase(row.sum, row.currency)),
          )
        }
        for (const budget of budgetsRes.rows) {
          const limit = toBase(budget.limit_amount, base_currency)
          const spent = spentByCategory.get(budget.id) ?? new Decimal(0)
          budgets.push({
            id: budget.id,
            name: budget.category_name,
            color: budget.category_color,
            limit: display(limit),
            spent: display(spent),
            percent: limit.gt(0)
              ? Math.round(spent.div(limit).toNumber() * 100)
              : 0,
          })
        }
      }

      // Debts: what is still outstanding, and the next due dates.
      const paymentsRes = debtsRes.rows.length
        ? await fastify.db.query(
            'SELECT debt_id, amount, currency FROM debt_payments WHERE debt_id = ANY($1)',
            [debtsRes.rows.map((debt) => debt.id)],
          )
        : { rows: [] }
      const paymentsByDebt = new Map()
      for (const payment of paymentsRes.rows) {
        if (!paymentsByDebt.has(payment.debt_id))
          paymentsByDebt.set(payment.debt_id, [])
        paymentsByDebt.get(payment.debt_id).push(payment)
      }
      let owed = new Decimal(0)
      let lent = new Decimal(0)
      for (const debt of debtsRes.rows) {
        const currency = debt.currency || base_currency
        const paid = paidInDebtCurrency(
          paymentsByDebt.get(debt.id) || [],
          currency,
          rates,
        )
        const value = toBase(remainingOnDebt(debt.amount, paid), currency)
        if (debt.type === 'borrow') owed = owed.plus(value)
        else lent = lent.plus(value)
      }

      // Upcoming payments: the active recurring rules and the debt installments, merged and
      // ordered exactly as the dashboard's own list (paid and skipped ones are left out).
      const horizon = shiftDays(serverToday, HORIZON_DAYS)
      const rules = await loadVisibleRules(fastify.db, userId)
      const activeRules = rules.filter((rule) => rule.is_active)
      const flags = await loadOccurrenceFlags(
        fastify.db,
        activeRules.map((rule) => rule.id),
      )
      const installments = await loadInstallmentOccurrences(
        fastify.db,
        userId,
        serverToday,
        horizon,
      )
      const upcoming = mergeOccurrences(
        projectOccurrences(activeRules, flags, serverToday, horizon),
        installments,
      )
        .filter((occurrence) => !occurrence.paid && !occurrence.skipped)
        .slice(0, upcoming_limit)
        .map((occurrence) => ({
          id: occurrence.id,
          name: occurrence.name ?? occurrence.category_name ?? '',
          date: occurrence.date,
          amount: display(
            toBase(occurrence.amount, occurrence.currency || base_currency),
          ),
          type: occurrence.type ?? 'expense',
        }))

      return {
        base_currency,
        total_balance: display(total),
        month: {
          income: display(income),
          expense: display(expense),
          net: display(income.minus(expense)),
        },
        accounts,
        top_categories: topCategories,
        budgets,
        debts: {
          owed: display(owed),
          lent: display(lent),
          count: debtsRes.rows.length,
          next: debtsRes.rows
            .filter((debt) => debt.due_date)
            .slice(0, upcoming_limit)
            .map((debt) => ({
              id: debt.id,
              name: debt.name,
              type: debt.type,
              date: debt.due_date,
              amount: display(
                toBase(debt.amount, debt.currency || base_currency),
              ),
            })),
        },
        upcoming,
      }
    },
  )

  // The one write another app may make: an ordinary transaction. Everything else (transfers, splits,
  // recurring rules, catalogues) stays in FinApp.
  fastify.post(
    '/integrations/transactions',
    {
      schema: {
        body: {
          type: 'object',
          required: ['account_id', 'amount', 'type'],
          properties: {
            account_id: { type: 'integer', minimum: 1 },
            category_id: { type: ['integer', 'null'], minimum: 1 },
            amount: { type: 'number', exclusiveMinimum: 0 },
            type: { type: 'string', enum: ['income', 'expense'] },
            date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
            note: { type: 'string', maxLength: 500 },
          },
        },
      },
    },
    async (request, reply) => {
      const userId = request.user.userId
      const lang = await getUserLang(fastify.db, userId)
      const {
        account_id,
        category_id = null,
        amount,
        type,
        note,
      } = request.body

      // The account must be one this token's owner may see, and a category must belong to them.
      const visible = await visibleAccountIds(fastify.db, userId)
      if (!visible.includes(account_id)) {
        reply.code(404)
        return errorBody('errors.account_not_found', {}, lang)
      }
      if (category_id !== null) {
        const owned = await fastify.db.query(
          'SELECT 1 FROM categories WHERE id = $1 AND (user_id = $2 OR user_id IS NULL)',
          [category_id, userId],
        )
        if (owned.rows.length === 0) {
          reply.code(404)
          return errorBody('errors.category_not_found', {}, lang)
        }
      }

      const { rows } = await fastify.db.query(
        `INSERT INTO transactions (user_id, account_id, category_id, amount, type, date, note)
         VALUES ($1, $2, $3, $4, $5, COALESCE($6::date, CURRENT_DATE), $7)
         RETURNING id, account_id, category_id, amount, type, date::text AS date, note`,
        [
          userId,
          account_id,
          category_id,
          amount,
          type,
          request.body.date ?? null,
          note ?? null,
        ],
      )

      reply.code(201)
      return { transaction: rows[0] }
    },
  )
}

export default integrationRoutes
