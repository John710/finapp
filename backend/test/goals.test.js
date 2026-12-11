import { describe, it, expect } from 'vitest'
import goalRoutes from '../routes/goals.js'
import { buildStubServer, TEST_USER as USER } from './helpers/stub-db.js'

function goalRow(overrides = {}) {
  return {
    id: 1,
    user_id: USER,
    name: 'Trip',
    target_amount: '1000',
    initial_amount: '100',
    currency: 'USD',
    target_date: null,
    tracking_type: 'manual',
    account_id: null,
    debt_id: null,
    archived_at: null,
    created_at: '2026-01-10T00:00:00.000Z',
    updated_at: '2026-01-10T00:00:00.000Z',
    created_month: '2026-01',
    ...overrides,
  }
}

function buildServer(handlers = []) {
  return buildStubServer(goalRoutes, [
    ...handlers,
    { match: /FROM exchange_rates/, rows: () => [] },
    {
      match: /CURRENT_DATE/,
      rows: () => [{ today: '2026-06-15' }],
    },
  ])
}

describe('GET /goals', () => {
  it('shows a manual goal from its typed starting amount, without a projection', async () => {
    const { app } = buildServer([
      { match: /FROM goals g/, rows: () => [goalRow()] },
    ])
    const res = await app.inject({ method: 'GET', url: '/goals' })
    expect(res.statusCode).toBe(200)
    const [goal] = res.json()
    expect(goal.current_amount).toBe(100)
    expect(goal.progress).toBe(10)
    expect(goal.pace).toBe(0)
    expect(goal.projected_date).toBeNull()
    expect(goal.monthly_needed).toBeNull()
    expect(goal.history.at(-1)).toMatchObject({ month: '2026-06', amount: 100 })
  })

  it('reads the current amount from the linked account balance and projects from its ledger', async () => {
    const { app } = buildServer([
      {
        match: /FROM goals g/,
        rows: () => [
          goalRow({
            tracking_type: 'account',
            account_id: 5,
            initial_amount: '200',
            created_month: '2026-03',
          }),
        ],
      },
      {
        match: /FROM accounts WHERE id = ANY/,
        rows: () => [
          { id: 5, name: 'Savings', currency: 'USD', balance: '500' },
        ],
      },
      {
        match: /date_trunc\('month', t\.date\)/,
        rows: () => [
          { account_id: 5, month: '2026-03', net: '100' },
          { account_id: 5, month: '2026-05', net: '50' },
        ],
      },
    ])
    const res = await app.inject({ method: 'GET', url: '/goals' })
    expect(res.statusCode).toBe(200)
    const [goal] = res.json()
    expect(goal.current_amount).toBe(500)
    expect(goal.account_name).toBe('Savings')
    expect(goal.history).toEqual([
      { month: '2026-03', amount: 300 },
      { month: '2026-04', amount: 300 },
      { month: '2026-05', amount: 350 },
      { month: '2026-06', amount: 350 },
    ])
    // Last three monthly changes are 0, 50, 0 — pace 16.67, 500 left is 30 months.
    expect(goal.pace).toBe(16.67)
    expect(goal.projected_date).toBe('2028-12-15')
  })

  it('reads debt progress from the payments made', async () => {
    const { app } = buildServer([
      {
        match: /FROM goals g/,
        rows: () => [
          goalRow({
            tracking_type: 'debt',
            debt_id: 9,
            initial_amount: '0',
          }),
        ],
      },
      {
        match: /FROM debts WHERE id = ANY/,
        rows: () => [{ id: 9, name: 'Loan', amount: '1000', currency: 'USD' }],
      },
      {
        match: /FROM debt_payments p WHERE/,
        rows: () => [
          {
            debt_id: 9,
            id: 1,
            amount: '200',
            currency: 'USD',
            pay_month: '2026-02',
          },
          {
            debt_id: 9,
            id: 2,
            amount: '100',
            currency: 'USD',
            pay_month: '2026-04',
          },
        ],
      },
    ])
    const res = await app.inject({ method: 'GET', url: '/goals' })
    expect(res.statusCode).toBe(200)
    const [goal] = res.json()
    expect(goal.current_amount).toBe(300)
    expect(goal.debt_name).toBe('Loan')
    expect(goal.history).toEqual([
      { month: '2026-01', amount: 0 },
      { month: '2026-02', amount: 200 },
      { month: '2026-03', amount: 200 },
      { month: '2026-04', amount: 300 },
      { month: '2026-05', amount: 300 },
      { month: '2026-06', amount: 300 },
    ])
  })
})

describe('POST /goals', () => {
  it('requires the link for account and debt tracking', async () => {
    const { app } = buildServer()
    const res = await app.inject({
      method: 'POST',
      url: '/goals',
      payload: { name: 'X', target_amount: 100, tracking_type: 'account' },
    })
    expect(res.statusCode).toBe(400)
    expect(res.json().error).toBe('GOAL_LINK_REQUIRED')
  })

  it('refuses a debt that does not belong to the user', async () => {
    const { app } = buildServer([
      { match: /FROM debts WHERE id = \$1 AND/, rows: () => [] },
    ])
    const res = await app.inject({
      method: 'POST',
      url: '/goals',
      payload: {
        name: 'X',
        target_amount: 100,
        tracking_type: 'debt',
        debt_id: 999,
      },
    })
    expect(res.statusCode).toBe(404)
    expect(res.json().error).toBe('DEBT_NOT_FOUND')
  })

  it('defaults an account goal currency and starting amount from the account', async () => {
    const account = { id: 5, name: 'Savings', currency: 'EUR', balance: '700' }
    const { app } = buildServer([
      { match: /FROM accounts WHERE id = \$1 AND/, rows: () => [account] },
      {
        match: /INSERT INTO goals/,
        rows: (params) => [
          goalRow({
            name: params[1],
            target_amount: String(params[2]),
            initial_amount: String(params[3]),
            currency: params[4],
            tracking_type: params[6],
            account_id: params[7],
            created_month: '2026-06',
          }),
        ],
      },
      { match: /FROM accounts WHERE id = ANY/, rows: () => [account] },
    ])
    const res = await app.inject({
      method: 'POST',
      url: '/goals',
      payload: {
        name: 'Flat',
        target_amount: 3000,
        tracking_type: 'account',
        account_id: 5,
      },
    })
    expect(res.statusCode).toBe(201)
    const goal = res.json()
    expect(goal.currency).toBe('EUR')
    expect(goal.initial_amount).toBe('700')
    expect(goal.current_amount).toBe(700)
  })

  it('creates a manual goal', async () => {
    const { app } = buildServer([
      {
        match: /INSERT INTO goals/,
        rows: (params) => [
          goalRow({
            name: params[1],
            target_amount: String(params[2]),
            initial_amount: String(params[3]),
            currency: params[4],
            created_month: '2026-06',
          }),
        ],
      },
    ])
    const res = await app.inject({
      method: 'POST',
      url: '/goals',
      payload: { name: 'Car', target_amount: 5000, initial_amount: 250 },
    })
    expect(res.statusCode).toBe(201)
    expect(res.json().current_amount).toBe(250)
  })
})

describe('DELETE /goals/:id', () => {
  it('archives an own goal', async () => {
    const { app } = buildServer([
      { match: /UPDATE goals SET archived_at/, rows: () => [{ id: 1 }] },
    ])
    const res = await app.inject({ method: 'DELETE', url: '/goals/1' })
    expect(res.statusCode).toBe(204)
  })

  it('404s on a missing goal', async () => {
    const { app } = buildServer([
      { match: /UPDATE goals SET archived_at/, rows: () => [] },
    ])
    const res = await app.inject({ method: 'DELETE', url: '/goals/99' })
    expect(res.statusCode).toBe(404)
    expect(res.json().error).toBe('GOAL_NOT_FOUND')
  })
})

describe('PUT /goals/:id', () => {
  it('404s on a missing goal', async () => {
    const { app } = buildServer([
      { match: /FROM goals g WHERE/, rows: () => [] },
    ])
    const res = await app.inject({
      method: 'PUT',
      url: '/goals/99',
      payload: { name: 'X' },
    })
    expect(res.statusCode).toBe(404)
    expect(res.json().error).toBe('GOAL_NOT_FOUND')
  })
})
