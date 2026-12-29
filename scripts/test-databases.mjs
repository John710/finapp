import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";

import path from "node:path";
import { fileURLToPath } from "node:url";

/** SQL fixture children inherit OS settings only; app configuration and Node preload flags are explicit. */
export function fixtureChildEnvironment(dummy, fixture, source = process.env) {
  const result = {};
  for (const key of [
    "PATH",
    "HOME",
    "USER",
    "LOGNAME",
    "SHELL",
    "PWD",
    "TMPDIR",
    "TMP",
    "TEMP",
    "SYSTEMROOT",
    "SystemRoot",
    "WINDIR",
    "COMSPEC",
    "PATHEXT",
    "APPDATA",
    "LOCALAPPDATA",
    "USERPROFILE",
    "HOMEDRIVE",
    "HOMEPATH",
    "LD_LIBRARY_PATH",
    "LANG",
    "LC_ALL",
    "CI",
  ]) {
    if (source[key] !== undefined) result[key] = source[key];
  }
  return { ...result, NODE_ENV: "test", ...dummy, ...fixture };
}

async function main() {
  /** CI owns the two disposable services. Never point this runner at an existing app database. */
  assert.equal(
    process.env.CI_DATABASE_FIXTURE,
    "1",
    "Explicit disposable CI services are required",
  );
  const app = JSON.parse(fs.readFileSync("package.json", "utf8")).name;
  assert.ok(["homehub", "familee", "finapp", "fitapp"].includes(app));
  const dummy = {
    AUTH_SECRET: "fixture-secret-0123456789abcdef0123456789",
    BETTER_AUTH_SECRET: "fixture-secret-0123456789abcdef0123456789",
    APP_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
    ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("hex"),
    BASE_URL: "http://localhost:3000",
    BETTER_AUTH_URL: "http://localhost:3000",
    TEST_APP: app,
  };
  function run(file, env, args = []) {
    const result = spawnSync(process.execPath, [...args, file], {
      stdio: "inherit",
      env: fixtureChildEnvironment(dummy, env),
    });
    assert.equal(result.status, 0, `Fixture command failed: ${file}`);
  }
  for (const dialect of ["pg", "mysql"]) {
    const base = new URL(process.env[dialect === "pg" ? "CI_POSTGRES_URL" : "CI_MYSQL_URL"]);
    assert.ok(["127.0.0.1", "localhost", "postgres", "mysql"].includes(base.hostname));
    let execute, close;
    if (dialect === "mysql") {
      const connection = await (await import("mysql2/promise")).createConnection(base.href);
      execute = (sql) => connection.query(sql);
      close = () => connection.end();
    } else if (app === "familee") {
      const client = (await import("postgres")).default(base.href);
      execute = (sql) => client.unsafe(sql);
      close = () => client.end();
    } else {
      const client = new (await import("pg")).Client({ connectionString: base.href });
      await client.connect();
      execute = (sql) => client.query(sql);
      close = () => client.end();
    }
    try {
      for (const kind of [
        "core",
        "adapter",
        ...(app === "familee" && dialect === "pg" ? ["seed"] : []),
      ]) {
        const name = `suite_db_core_${app}_${dialect}_${kind}`;
        const quoted = dialect === "mysql" ? `\`${name}\`` : `"${name}"`;
        await execute(`CREATE DATABASE ${quoted}`);
        const url = new URL(base);
        url.pathname = `/${name}`;
        const env = {
          DATABASE_URL: url.href,
          TEST_DB_URL: url.href,
          TEST_PG_DRIVER: app === "familee" ? "postgres-js" : "pg",
        };
        try {
          if (kind === "core")
            run("scripts/test-db-core.mjs", env, ["--import", "./tests/resolve.mjs", "--test"]);
          else {
            const migrate = app === "familee" ? "db/migrate.mjs" : "scripts/migrate.mjs";
            run(migrate, env);
            run(migrate, env);
            if (kind === "adapter")
              run("scripts/test-db-adapter.mjs", env, [
                "--import",
                "./tests/resolve.mjs",
                "--test",
              ]);
            else {
              const result = spawnSync("bash", ["db/tools.sh", "seed", "test"], {
                stdio: "inherit",
                env: fixtureChildEnvironment(dummy, env),
              });
              assert.equal(result.status, 0, "Familee seed/smoke failed");
            }
          }
        } finally {
          await execute(`DROP DATABASE ${quoted}`);
        }
      }
    } finally {
      await close();
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await main();
