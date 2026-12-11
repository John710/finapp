import bcrypt from 'bcryptjs'
import { errorBody } from '../services/i18n.js'
import { passwordTooLong } from '../services/credentials.js'
import { env } from '../services/env.js'

// The first run: the instance has no account yet, so the person in front of it creates the
// administrator. Registration is never open afterwards — everybody else joins through an invite
// link (/api/v1/invite/:code), exactly as in HomeHub and Familee.
//
// The advisory lock keeps two simultaneous setup requests from creating two accounts.
async function setupRoutes(fastify) {
  fastify.post(
    '/setup',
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

      const client = await fastify.db.connect()
      try {
        await client.query('BEGIN')
        await client.query('SELECT pg_advisory_xact_lock(123456)')
        const existing = await client.query('SELECT 1 FROM users LIMIT 1')
        if (existing.rows.length > 0) {
          await client.query('ROLLBACK')
          reply.code(409)
          return errorBody('auth.setup_done', {}, lang)
        }

        const hash = await bcrypt.hash(password, 12)
        // The first account is the administrator.
        await client.query(
          'INSERT INTO users (login, password_hash, language, role) VALUES ($1, $2, $3, $4)',
          [login, hash, lang, 'admin'],
        )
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

export default setupRoutes
