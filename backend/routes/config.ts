import type { FastifyInstance } from "fastify";
import { env } from "../services/env.ts";

export default async function configRoutes(fastify: FastifyInstance) {
  fastify.get(
    "/config/public",
    {
      config: { public: true },
    },
    async () => {
      return {
        defaultLanguage: env.DEFAULT_LANG || "en",
      };
    },
  );
}
