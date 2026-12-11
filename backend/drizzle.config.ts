import { defineConfig } from "drizzle-kit";

/**
 * Generation only (the runtime migrator is scripts/migrate.mjs). The dialect
 * follows FINAPP_DRIZZLE_DIALECT (sqlite | pg | mysql); without it, sqlite —
 * the zero-config default — is generated.
 */
const which = process.env.FINAPP_DRIZZLE_DIALECT ?? "sqlite";
const dialect = which === "pg" ? "postgresql" : which;

export default defineConfig({
  dialect: dialect as "sqlite" | "postgresql" | "mysql",
  schema: `./db/schema-${which}`,
  out: `./db/migrations-${which}`,
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "file:./data/finapp.db",
  },
});
