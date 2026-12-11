import bcrypt from 'bcryptjs'
import crypto from 'node:crypto'
import { passwordTooLong } from '../services/credentials.js'
import { getUserLang, errorBody } from '../services/i18n.js'
import { env } from '../services/env.js'

// Invitations, as in HomeHub and Familee: there is no public sign-up. The administrator hands out a
// link (`/invite?code=...`), and the person behind it creates their own account. The code is random,
// may expire, and is marked used the moment the account exists — one link, one person.
//
// The administrator's routes require the admin role; the two invitee routes are public (the visitor
// has no account yet).

/** How long a fresh invite stays usable unless the administrator says otherwise. */
const DEFAULT_TTL_DAYS = 7

/** The invite behind a code, when it is still usable. */
async function usableInvite(fastify, code) {
  const value = String(code || '').trim()
  if (!value) return null
  const { rows } = await fastify.db.query(
    `SELECT id, role FROM invites
     WHERE code = $1 AND used_at IS NULL AND (expires_at IS NULL OR expires_at > NOW())`,
    [value],
  )
  return rows[0] ?? null
}

async function inviteRoutes(fastify) {
  // ── The administrator ──────────────────────────────────────────────────────────────────────

  fastify.get('/invites', async (request, reply) => {
    if (request.user.role !== 'admin') {
      reply.code(403)
      return errorBody(
        'errors.not_allowed',
        {},
        await getUserLang(fastify.db, request.user.userId),
      )
    }
    const { rows } = await fastify.db.query(
      `SELECT id, code, role, created_at, expires_at, used_at, used_by
       FROM invites ORDER BY created_at DESC`,
    )
    return rows
  })

  fastify.post(
    '/invites',
    {
      schema: {
        body: {
          type: 'object',
          properties: {
            role: { type: 'string', enum: ['user', 'admin'], default: 'user' },
            expires_in_days: {
              type: 'integer',
              minimum: 0,
              maximum: 3650,
              default: DEFAULT_TTL_DAYS,
            },
          },
        },
      },
    },
    async (request, reply) => {
      if (request.user.role !== 'admin') {
        reply.code(403)
        return errorBody(
          'errors.not_allowed',
          {},
          await getUserLang(fastify.db, request.user.userId),
        )
      }
      const role = request.body?.role === 'admin' ? 'admin' : 'user'
      const days = request.body?.expires_in_days ?? DEFAULT_TTL_DAYS
      const expiresAt =
        days > 0 ? new Date(Date.now() + days * 86_400_000) : null
      const code = crypto.randomBytes(16).toString('base64url')

      const { rows } = await fastify.db.query(
        `INSERT INTO invites (code, role, created_by, expires_at)
         VALUES ($1, $2, $3, $4)
         RETURNING id, code, role, created_at, expires_at`,
        [code, role, request.user.userId, expiresAt],
      )
      reply.code(201)
      return rows[0]
    },
  )

  fastify.delete(
    '/invites/:id',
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
      if (request.user.role !== 'admin') {
        reply.code(403)
        return errorBody(
          'errors.not_allowed',
          {},
          await getUserLang(fastify.db, request.user.userId),
        )
      }
      const result = await fastify.db.query(
        'DELETE FROM invites WHERE id = $1',
        [request.params.id],
      )
      if (result.rowCount === 0) {
        reply.code(404)
        return errorBody(
          'errors.invite_not_found',
          {},
          await getUserLang(fastify.db, request.user.userId),
        )
      }
      reply.code(204)
      return null
    },
  )

  // ── The invited person ─────────────────────────────────────────────────────────────────────

  // What the invite page needs before it draws a form.
  fastify.get(
    '/invite/:code',
    { config: { public: true } },
    async (request, reply) => {
      const invite = await usableInvite(fastify, request.params.code)
      if (!invite) {
        reply.code(404)
        return errorBody('errors.invite_invalid', {})
      }
      return { valid: true, role: invite.role }
    },
  )

  // The account is created here; signing in happens afterwards with the usual form.
  fastify.post(
    '/invite/:code',
    {
      config: { public: true, rateLimit: { max: 10, timeWindow: '1 minute' } },
      schema: {
        body: {
          type: 'object',
          required: ['login', 'password'],
          properties: {
            login: { type: 'string', minLength: 3, maxLength: 64 },
            password: { type: 'string', minLength: 8, maxLength: 128 },
            language: { type: 'string', default: 'en' },
          },
        },
      },
    },
    async (request, reply) => {
      const { login, password, language } = request.body
      const lang = language || env.DEFAULT_LANG || 'en'
      if (passwordTooLong(password)) {
        reply.code(400)
        return errorBody('auth.password_too_long', {}, lang)
      }

      const invite = await usableInvite(fastify, request.params.code)
      if (!invite) {
        reply.code(404)
        return errorBody('errors.invite_invalid', {}, lang)
      }

      const client = await fastify.db.connect()
      try {
        await client.query('BEGIN')
        const hash = await bcrypt.hash(password, 12)
        const created = await client.query(
          'INSERT INTO users (login, password_hash, language, role) VALUES ($1, $2, $3, $4) RETURNING id',
          [login, hash, lang, invite.role === 'admin' ? 'admin' : 'user'],
        )
        // The code is taken in the same transaction: two people cannot share one link.
        const marked = await client.query(
          'UPDATE invites SET used_at = NOW(), used_by = $1 WHERE id = $2 AND used_at IS NULL RETURNING id',
          [created.rows[0].id, invite.id],
        )
        if (marked.rowCount === 0) {
          await client.query('ROLLBACK')
          reply.code(409)
          return errorBody('errors.invite_used', {}, lang)
        }
        await client.query('COMMIT')
        return { success: true }
      } catch (err) {
        await client.query('ROLLBACK')
        throw err
      } finally {
        client.release()
      }
    },
  )
}

export default inviteRoutes
