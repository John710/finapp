import { env } from '../services/env.ts'

export default async function configRoutes(fastify, opts) {
  fastify.get('/config/public', {
    config: { public: true }
  }, async (request, reply) => {
    return {
      defaultLanguage: env.DEFAULT_LANG || 'en'
    }
  })
}
