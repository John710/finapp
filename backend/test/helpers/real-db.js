import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Real-database test harness (the stub-db era is over for auth): each test
// file points DATABASE_URL at a fresh temporary SQLite file BEFORE any db or
// env module is imported (vi.hoisted in the test file), applies the shipped
// migrations, then exercises the real code paths end to end.
//
// vi.hoisted(() => {
//   const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'finapp-test-'))
//   process.env.DATABASE_URL = `file:${path.join(dir, 'test.db')}`
//   process.env.JWT_SECRET = 'test-secret-9f8e7d6c5b4a3210-QWERTYUIOP'
//   process.env.ENCRYPTION_KEY = 'ab'.repeat(32)
// })
export function testDbFileFromEnv() {
  return process.env.DATABASE_URL.replace(/^file:/, '')
}

export async function migrateRealDb() {
  const Database = (await import('better-sqlite3')).default
  const { drizzle } = await import('drizzle-orm/better-sqlite3')
  const { migrate } = await import('drizzle-orm/better-sqlite3/migrator')
  const here = path.dirname(fileURLToPath(import.meta.url))
  const folder = path.join(here, '..', '..', 'db', 'migrations-sqlite')
  const sqlite = new Database(testDbFileFromEnv())
  sqlite.pragma('foreign_keys = ON')
  migrate(drizzle(sqlite), { migrationsFolder: folder })
  sqlite.close()
}

export async function loadDb() {
  const index = await import('../../db/index.ts')
  const schemaMod = await import('../../db/schema.ts')
  const helpers = await import('../../db/helpers.ts')
  return { db: index.db, schema: schemaMod.schema, ...helpers }
}

export function makeTestDbDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix))
}
