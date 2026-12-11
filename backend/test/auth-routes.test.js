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
  process.env.DATABASE_URL = `file:/tmp/finapp-auth-routes-${Date.now()}.db`
  process.env.JWT_SECRET = 'test-secret-9f8e7d6c5b4a3210-QWERTYUIOP-asdfghjkl'
  process.env.ENCRYPTION_KEY = 'ab'.repeat(32)
})

const { migrateRealDb, loadDb } = await import('./helpers/real-db.js')
const Fastify = (await import('fastify')).default
const { default: authPlugin } = await import('../plugins/auth.ts')
const { default: authRoutes } = await import('../routes/auth.ts')
const { createUserAccount } = await import('../services/auth.ts')
const { eq } = await import('drizzle-orm')

// RFC 6238 TOTP (SHA-1, 6 digits, 30s step) for the base32 secrets better-auth
// hands out — enough to drive the 2FA routes without another dependency.
function base32Decode(text) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  const cleaned = text.toUpperCase().replace(/=+$/, '')
  let bits = 0
  let value = 0
  const bytes = []
  for (const ch of cleaned) {
    const idx = alphabet.indexOf(ch)
    if (idx < 0) throw new Error(`bad base32 char ${ch}`)
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      bytes.push((value >> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return Buffer.from(bytes)
}

function totpCode(secretBase32) {
  const counter = Math.floor(Date.now() / 30000)
  const msg = Buffer.alloc(8)
  msg.writeBigUInt64BE(BigInt(counter))
  const digest = crypto
    .createHmac('sha1', base32Decode(secretBase32))
    .update(msg)
    .digest()
  const offset = digest[digest.length - 1] & 0x0f
  const bin =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff)
  return String(bin % 1000000).padStart(6, '0')
}

function cookiePairFrom(res, name) {
  const all = res.headers['set-cookie'] ?? []
  const list = Array.isArray(all) ? all : [all]
  // Last value wins, as in a browser processing ordered Set-Cookie headers.
  let found = null
  for (const entry of list) {
    const pair = String(entry).split(';')[0]
    if (pair.startsWith(`${name}=`)) found = pair
  }
  return found
}

function sessionPair(res) {
  return cookiePairFrom(res, 'better-auth.session_token')
}

let app, db, schema

beforeAll(async () => {
  await migrateRealDb()
  ;({ db, schema } = await loadDb())
  app = Fastify()
  await app.register(authPlugin)
  await app.register(authRoutes, { prefix: '/api/v1' })
  await app.ready()
})

afterAll(async () => {
  await app.close()
})

describe('setup-required and login', () => {
  let cookie

  it('reports setup required on an empty instance', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/auth/setup-required' })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ required: true })
  })

  it('creates the account through the shared helper and flips the flag', async () => {
    const userId = await createUserAccount({
      login: 'alice',
      password: 'alice-password-123',
      role: 'admin',
    })
    expect(userId).toBeGreaterThan(0)
    const res = await app.inject({ method: 'GET', url: '/api/v1/auth/setup-required' })
    expect(res.json()).toEqual({ required: false })
  })

  it('refuses a wrong password with the uniform envelope', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { login: 'alice', password: 'not-the-password' },
    })
    expect(res.statusCode).toBe(401)
    expect(res.json().error).toBeTruthy()
    expect(res.json().message).toBeTruthy()
  })

  it('signs in and sets the session cookie', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { login: 'alice', password: 'alice-password-123' },
    })
    expect(res.statusCode).toBe(200)
    expect(res.json().user).toMatchObject({ login: 'alice', role: 'admin', totp_enabled: false })
    cookie = sessionPair(res)
    expect(cookie).toBeTruthy()
  })

  it('restores the session through /auth/refresh', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: { cookie },
    })
    expect(res.statusCode).toBe(200)
    expect(res.json().user.login).toBe('alice')
  })

  it('answers /users/me for the session and 401 without one', async () => {
    const me = await app.inject({ method: 'GET', url: '/api/v1/users/me', headers: { cookie } })
    expect(me.statusCode).toBe(200)
    expect(me.json().login).toBe('alice')
    const anon = await app.inject({ method: 'GET', url: '/api/v1/users/me' })
    expect(anon.statusCode).toBe(401)
  })

  it('lists sessions with the current one marked', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/users/sessions', headers: { cookie } })
    expect(res.statusCode).toBe(200)
    const sessions = res.json().sessions
    expect(sessions.length).toBeGreaterThan(0)
    expect(sessions.filter((s) => s.is_current)).toHaveLength(1)
  })
})

describe('password change', () => {
  let cookie

  it('changes the password and keeps the current session', async () => {
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { login: 'alice', password: 'alice-password-123' },
    })
    cookie = sessionPair(login)
    const changed = await app.inject({
      method: 'POST',
      url: '/api/v1/users/change-password',
      headers: { cookie },
      payload: { current_password: 'alice-password-123', new_password: 'alice-new-password-456' },
    })
    expect(changed.statusCode).toBe(200)
    cookie = sessionPair(changed) ?? cookie
    const me = await app.inject({ method: 'GET', url: '/api/v1/users/me', headers: { cookie } })
    expect(me.statusCode).toBe(200)
  })

  it('signs in with the new password only', async () => {
    const old = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { login: 'alice', password: 'alice-password-123' },
    })
    expect(old.statusCode).toBe(401)
    const fresh = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { login: 'alice', password: 'alice-new-password-456' },
    })
    expect(fresh.statusCode).toBe(200)
  })
})

describe('two-factor flow', () => {
  const PASSWORD = 'alice-new-password-456'
  let cookie
  let secret

  it('sets up TOTP and confirms it with a code', async () => {
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { login: 'alice', password: PASSWORD },
    })
    cookie = sessionPair(login)

    const setup = await app.inject({
      method: 'POST',
      url: '/api/v1/users/2fa/setup',
      headers: { cookie },
      payload: { password: PASSWORD },
    })
    expect(setup.statusCode).toBe(200)
    expect(setup.json().secret).toBeTruthy()
    expect(setup.json().otpauth_url).toContain('otpauth://')
    expect(setup.json().qr).toMatch(/^data:image\//)
    secret = setup.json().secret

    const enable = await app.inject({
      method: 'POST',
      url: '/api/v1/users/2fa/enable',
      headers: { cookie },
      payload: { code: totpCode(secret) },
    })
    expect(enable.statusCode).toBe(200)
    cookie = sessionPair(enable) ?? cookie

    const me = await app.inject({ method: 'GET', url: '/api/v1/users/me', headers: { cookie } })
    expect(me.json().totp_enabled).toBe(true)
  })

  it('demands the code at the next login', async () => {
    const noCode = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { login: 'alice', password: PASSWORD },
    })
    expect(noCode.statusCode).toBe(401)
    expect(noCode.json().totp_required).toBe(true)

    const wrong = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { login: 'alice', password: PASSWORD, totp_code: '000000' },
    })
    expect(wrong.statusCode).toBe(401)
    expect(wrong.json().totp_required).toBe(true)

    const right = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { login: 'alice', password: PASSWORD, totp_code: totpCode(secret) },
    })
    expect(right.statusCode).toBe(200)
    expect(right.json().user.totp_enabled).toBe(true)
    cookie = sessionPair(right)
    expect(cookie).toBeTruthy()
  })

  it('disables 2FA with the password and logs in without a code again', async () => {
    const disabled = await app.inject({
      method: 'POST',
      url: '/api/v1/users/2fa/disable',
      headers: { cookie },
      payload: { password: PASSWORD, code: totpCode(secret) },
    })
    expect(disabled.statusCode).toBe(200)

    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { login: 'alice', password: PASSWORD },
    })
    expect(login.statusCode).toBe(200)
    expect(login.json().user.totp_enabled).toBe(false)
  })
})

describe('logout', () => {
  it('ends the session', async () => {
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { login: 'alice', password: 'alice-new-password-456' },
    })
    const cookie = sessionPair(login)
    const out = await app.inject({
      method: 'POST',
      url: '/api/v1/users/logout',
      headers: { cookie },
    })
    expect(out.statusCode).toBe(200)
    const me = await app.inject({ method: 'GET', url: '/api/v1/users/me', headers: { cookie } })
    expect(me.statusCode).toBe(401)
  })
})
