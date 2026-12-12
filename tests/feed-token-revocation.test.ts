/** The actual feed-token DELETE route with MySQL SQL/result shapes and temporary SQLite. */
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { after, it } from "node:test";
import Database from "better-sqlite3";
import { int, mysqlTable, varchar } from "drizzle-orm/mysql-core";
import { drizzle } from "drizzle-orm/mysql-proxy";
import { NextRequest } from "next/server";

const sqlite = new Database(":memory:");
sqlite.exec(
  "CREATE TABLE recurring_feed_tokens (id INTEGER PRIMARY KEY, user_id INTEGER, revoked_at TEXT); INSERT INTO recurring_feed_tokens VALUES (1,10,NULL),(2,20,NULL)",
);
const schema = {
  recurringFeedTokens: mysqlTable("recurring_feed_tokens", {
    id: int("id"),
    userId: int("user_id"),
    revokedAt: varchar("revoked_at", { length: 64 }),
  }),
};
const db = drizzle(async (sql, params, method) => {
  const statement = sqlite.prepare(sql);
  if (method === "all") return { rows: statement.raw().all(...params) };
  return { rows: [{ affectedRows: statement.run(...params).changes }] };
});
const key = "finapp-feed-token-revocation-fixture";
Object.assign(globalThis, { [key]: { db, schema } });
const hook = registerHooks({
  resolve(specifier, context, next) {
    let source: string | undefined;
    const entry = `const state = globalThis[${JSON.stringify(key)}];`;
    if (specifier === "@/lib/db") source = `${entry} export const db = state.db;`;
    if (specifier === "@/lib/db/schema") source = `${entry} export const schema = state.schema;`;
    if (specifier === "@/lib/auth-session")
      source = `
    export const resolveUser = async () => ({user:{userId:10}});
    export const getUserLang = async () => 'en';
    export const parseIdParam = value => /^\\d+$/.test(value) ? Number(value) : null;
    export const storageNow = () => '2026-01-01 00:00:00';
    export const jsonError = (error, lang, status) => Response.json({error},{status});
  `;
    return source
      ? { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true }
      : next(specifier, context);
  },
});
after(() => {
  hook.deregister();
  Reflect.deleteProperty(globalThis, key);
  sqlite.close();
});

it("revokes exactly once, rejects another owner's token and reports invalid IDs", async () => {
  const { DELETE } = await import("../src/app/api/v1/recurring/feed-tokens/[id]/route.ts");
  const revoke = (id: string) =>
    DELETE(
      new NextRequest(`https://finapp.example/api/v1/recurring/feed-tokens/${id}`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id }) },
    );
  assert.equal((await revoke("2")).status, 404);
  assert.deepEqual(
    sqlite.prepare("SELECT revoked_at FROM recurring_feed_tokens WHERE id=2").get(),
    { revoked_at: null },
  );
  assert.equal((await revoke("1")).status, 204);
  assert.deepEqual(
    sqlite.prepare("SELECT revoked_at FROM recurring_feed_tokens WHERE id=1").get(),
    { revoked_at: "2026-01-01 00:00:00" },
  );
  assert.equal((await revoke("1")).status, 404);
  assert.equal((await revoke("bad")).status, 400);
});
