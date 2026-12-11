import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'

// The environment is parsed when db/env modules are first imported, so the
// test database URL and secrets must be in place before those imports.
vi.hoisted(() => {
  // Unique per run: the db singleton opens this file at import time, so it
  // must not be deleted or reused underneath it afterwards.
  process.env.DATABASE_URL = `file:/tmp/finapp-auth-plugin-${Date.now()}.db`
  process.env.JWT_SECRET = 'test-secret-9f8e7d6c5b4a3210-QWERTYUIOP-asdfghjkl'
  process.env.ENCRYPTION_KEY = 'ab'.repeat(32)
})

const { migrateRealDb, loadDb } = await import('./helpers/real-db.js')
const Fastify = (await import('fastify')).default
const { default: authPlugin, apiTokenForbidden } = await import('../plugins/auth.ts')
const { auth } = await import('../services/auth.ts')
const { eq } = await import('drizzle-orm')

const API_TOKEN = 'a'.repeat(64)
const API_TOKEN_HASH = crypto.createHash('sha256').update(API_TOKEN).digest('hex')

let db, schema, insertReturning, app, aliceId

async function seedUser({ login, role = 'user' }) {
  return insertReturning(
    schema.users,
    {
      login,
      username: login,
      name: login,
      email: `${login}@finapp.invalid`,
      passwordHash: 'unused-drizzle-seed',
      role,
    },
    schema.users.id,
  )
}

beforeAll(async () => {
  await migrateRealDb()
  ;({ db, schema, insertReturning } = await loadDb())
  const alice = await seedUser({ login: 'alice' })
  aliceId = alice.id
  await db.insert(schema.apiTokens).values({
    userId: aliceId,
    name: 'test token',
    tokenHash: API_TOKEN_HASH,
  })

  app = Fastify()
  await app.register(authPlugin)
  app.get('/api/v1/ping', async (request) => ({ user: request.user }))
  app.get('/api/v1/users/tokens', async () => ({ ok: true }))
  app.get('/public/ping', { config: { public: true } }, async () => ({ ok: true }))
  await app.ready()
})

afterAll(async () => {
  await app.close()
})

describe('auth hook', () => {
  it('answers 401 without any credential', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/ping' })
    expect(res.statusCode).toBe(401)
    expect(res.json().error).toBeTruthy()
  })

  it('resolves a personal API token and marks the request', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/ping',
      headers: { authorization: `Bearer ${API_TOKEN}` },
    })
    expect(res.statusCode).toBe(200)
    expect(res.json().user).toMatchObject({
      userId: aliceId,
      login: 'alice',
      role: 'user',
      viaApiToken: true,
    })
  })

  it('refuses an API token on credential routes with 403', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/users/tokens',
      headers: { authorization: `Bearer ${API_TOKEN}` },
    })
    expect(res.statusCode).toBe(403)
  })

  it('reads the role from the database on every request', async () => {
    await db.update(schema.users).set({ role: 'admin' }).where(eq(schema.users.id, aliceId))
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/ping',
      headers: { authorization: `Bearer ${API_TOKEN}` },
    })
    expect(res.json().user.role).toBe('admin')
    await db.update(schema.users).set({ role: 'user' }).where(eq(schema.users.id, aliceId))
  })

  it('rejects a token whose user was deleted', async () => {
    const ghost = await seedUser({ login: 'ghost' })
    const token = 'b'.repeat(64)
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex')
    await db.insert(schema.apiTokens).values({ userId: ghost.id, name: 'ghost', tokenHash })
    await db.delete(schema.users).where(eq(schema.users.id, ghost.id))
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/ping',
      headers: { authorization: `Bearer ${token}` },
    })
    expect(res.statusCode).toBe(401)
  })

  it('resolves a better-auth session cookie', async () => {
    await auth.api.signUpEmail({
      body: {
        name: 'carol',
        email: 'carol@finapp.invalid',
        username: 'carol',
        password: 'carol-password-123',
      },
    })
    const signIn = await auth.api.signInUsername({
      body: { username: 'carol', password: 'carol-password-123' },
      returnHeaders: true,
    })
    const cookie = signIn.headers.get('set-cookie').split(';')[0]
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/ping',
      headers: { cookie },
    })
    expect(res.statusCode).toBe(200)
    expect(res.json().user).toMatchObject({ login: 'carol', viaApiToken: false })
  })

  it('lets public routes through without credentials', async () => {
    const res = await app.inject({ method: 'GET', url: '/public/ping' })
    expect(res.statusCode).toBe(200)
  })
})

describe('apiTokenForbidden', () => {
  it('blocks credential and admin surfaces', () => {
    expect(apiTokenForbidden('GET', '/api/v1/users/tokens')).toBe(true)
    expect(apiTokenForbidden('POST', '/api/v1/users/change-password')).toBe(true)
    expect(apiTokenForbidden('POST', '/api/v1/users/logout-all')).toBe(true)
    expect(apiTokenForbidden('POST', '/api/v1/users/2fa/setup')).toBe(true)
    expect(apiTokenForbidden('GET', '/api/v1/admin/users')).toBe(true)
    expect(apiTokenForbidden('DELETE', '/api/v1/recurring/feed-tokens/1')).toBe(true)
  })

  it('allows ordinary finance reads and writes', () => {
    expect(apiTokenForbidden('GET', '/api/v1/transactions')).toBe(false)
    expect(apiTokenForbidden('POST', '/api/v1/transactions')).toBe(false)
    expect(apiTokenForbidden('GET', '/api/v1/shares')).toBe(false)
  })

  it('blocks share mutations but not share reads', () => {
    expect(apiTokenForbidden('POST', '/api/v1/shares')).toBe(true)
    expect(apiTokenForbidden('GET', '/api/v1/shares/1')).toBe(false)
  })
})
