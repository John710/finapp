import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createCipheriv } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import Database from "better-sqlite3";
import { migrateSecrets, openSecretsDatabase } from "../scripts/secrets-migration.mjs";
import { decryptVersionedSecret, encryptVersionedSecret } from "../src/lib/secret-crypto.mjs";
import { LEGACY_FINAPP, LEGACY_HOMEHUB, LEGACY_PLAINTEXT } from "./secret-crypto-vectors.mjs";

const key = Buffer.alloc(32, 7);
const manifest = { legacy: "homehub", targets: [{ table: "secrets", columns: ["value"] }] };

async function fixture(
  run: (file: string, database: InstanceType<typeof Database>) => Promise<void>,
) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "suite-secrets-"));
  const file = path.join(directory, "fixture.db");
  const database = new Database(file);
  database.exec("CREATE TABLE secrets (id INTEGER PRIMARY KEY, value TEXT)");
  try {
    await run(file, database);
  } finally {
    database.close();
    for (const name of fs.readdirSync(directory)) fs.unlinkSync(path.join(directory, name));
    fs.rmdirSync(directory);
  }
}

describe("explicit secrets migration", () => {
  it("dry-runs without writes, migrates legacy cells and is idempotent", async () => {
    await fixture(async (file, database) => {
      database.prepare("INSERT INTO secrets VALUES (?, ?)").run(1, LEGACY_HOMEHUB);
      database.prepare("INSERT INTO secrets VALUES (?, ?)").run(2, null);
      const current = encryptVersionedSecret("current", key);
      database.prepare("INSERT INTO secrets VALUES (?, ?)").run(3, current);
      const preview = await openSecretsDatabase(`file:${file}`, false);
      try {
        assert.deepEqual(await migrateSecrets(preview, manifest, key), {
          pending: 1,
          unchanged: 1,
          applied: 0,
        });
        assert.equal(
          (database.prepare("SELECT value FROM secrets WHERE id=1").get() as { value: string })
            .value,
          LEGACY_HOMEHUB,
        );
      } finally {
        await preview.close();
      }
      const writer = await openSecretsDatabase(`file:${file}`, true);
      try {
        assert.equal((await migrateSecrets(writer, manifest, key, true)).applied, 1);
        const rows = database.prepare("SELECT value FROM secrets ORDER BY id").all() as {
          value: string | null;
        }[];
        assert.equal(decryptVersionedSecret(rows[0].value as string, key), LEGACY_PLAINTEXT);
        assert.equal(rows[1].value, null);
        assert.equal(rows[2].value, current);
        assert.deepEqual(await migrateSecrets(writer, manifest, key, true), {
          pending: 0,
          unchanged: 2,
          applied: 0,
        });
      } finally {
        await writer.close();
      }
    });
  });
  it("checks every cell before writing and rolls back a failed compare-and-swap", async () => {
    await fixture(async (file, database) => {
      database.prepare("INSERT INTO secrets VALUES (?, ?)").run(1, LEGACY_HOMEHUB);
      database.prepare("INSERT INTO secrets VALUES (?, ?)").run(2, "suite-secret:v1:broken");
      const writer = await openSecretsDatabase(file, true);
      try {
        let writes = 0;
        const update = writer.update.bind(writer);
        writer.update = async (change) => {
          writes++;
          return update(change);
        };
        await assert.rejects(migrateSecrets(writer, manifest, key, true));
        assert.equal(writes, 0);
        database.prepare("UPDATE secrets SET value=? WHERE id=2").run(LEGACY_HOMEHUB);
        writer.update = async (change) => (change.id === 2 ? 0 : update(change));
        await assert.rejects(migrateSecrets(writer, manifest, key, true), /Concurrent/);
        const values = database.prepare("SELECT value FROM secrets").all() as { value: string }[];
        assert.deepEqual(
          values.map((row) => row.value),
          [LEGACY_HOMEHUB, LEGACY_HOMEHUB],
        );
        await assert.rejects(migrateSecrets(writer, manifest, Buffer.alloc(32, 9), true));
        assert.equal(
          (
            database
              .prepare("SELECT count(*) AS n FROM secrets WHERE value=?")
              .get(LEGACY_HOMEHUB) as { n: number }
          ).n,
          2,
        );
      } finally {
        await writer.close();
      }
    });
  });
  it("preflights constrained columns before any writes", async () => {
    let writes = 0;
    const adapter = {
      dialect: "pg",
      read: async () => [{ id: 1, value: "a".repeat(255) }],
      update: async () => {
        writes++;
        return 1;
      },
      begin: async () => {},
      rollback: async () => {},
      commit: async () => {},
    };
    await assert.rejects(
      migrateSecrets(
        adapter,
        {
          legacy: "finapp",
          targets: [{ table: "secrets", columns: ["value"], limits: { value: 255 } }],
        },
        key,
        true,
      ),
      /capacity/,
    );
    assert.equal(writes, 0);
  });
  it("never creates a missing SQLite database, including in apply mode", async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "suite-secret-absent-"));
    try {
      for (const apply of [false, true])
        await assert.rejects(openSecretsDatabase(path.join(directory, "absent.db"), apply));
      assert.deepEqual(fs.readdirSync(directory), []);
    } finally {
      fs.rmdirSync(directory);
    }
  });
  it("actual CLI requires backup acknowledgement and does not expose values on errors", async () => {
    await fixture(async (file, database) => {
      const app = JSON.parse(fs.readFileSync("package.json", "utf8")).name;
      database.exec(
        'CREATE TABLE integration_connection (id TEXT PRIMARY KEY, secret_blob TEXT); CREATE TABLE "user" (id TEXT PRIMARY KEY, vapid_private_key TEXT, shoutrrr_url TEXT); CREATE TABLE users (id INTEGER PRIMARY KEY, coingecko_api_key TEXT, vapid_private_key TEXT, shoutrrr_url TEXT)',
      );
      database
        .prepare("INSERT INTO integration_connection VALUES (?, ?)")
        .run("id", LEGACY_HOMEHUB);
      database
        .prepare("INSERT INTO users VALUES (?, ?, ?, ?)")
        .run(7, LEGACY_FINAPP, null, "plaintext-test-key");
      const childEnv = {
        ...process.env,
        DATABASE_URL: `file:${file}`,
        APP_ENCRYPTION_KEY: key.toString("base64"),
        ENCRYPTION_KEY: key.toString("hex"),
      };
      const run = (...args: string[]) =>
        spawnSync(process.execPath, ["scripts/migrate-secrets.mjs", ...args], {
          env: childEnv,
          encoding: "utf8",
        });
      assert.equal(run().status, 0);
      assert.equal(run("--apply").status, 1);
      assert.equal(run("--unknown").status, 1);
      const unchanged =
        app === "homehub"
          ? (
              database.prepare("SELECT secret_blob AS v FROM integration_connection").get() as {
                v: string;
              }
            ).v
          : (database.prepare("SELECT coingecko_api_key AS v FROM users").get() as { v: string }).v;
      assert.equal(unchanged, app === "homehub" ? LEGACY_HOMEHUB : LEGACY_FINAPP);
      const result = run("--apply", "--backup-confirmed");
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, /written=/);
      const second = run();
      assert.equal(second.status, 0);
      assert.match(second.stdout, /pending=0/);
      const fileEnv: NodeJS.ProcessEnv = { ...childEnv, DATA_DIR: path.dirname(file) };
      delete fileEnv.APP_ENCRYPTION_KEY;
      delete fileEnv.ENCRYPTION_KEY;
      fs.writeFileSync(
        path.join(path.dirname(file), ".encryption-key"),
        `${key.toString(app === "homehub" ? "base64" : "hex")}\n`,
        { mode: 0o600 },
      );
      const persisted = spawnSync(process.execPath, ["scripts/migrate-secrets.mjs"], {
        env: fileEnv,
        encoding: "utf8",
      });
      assert.equal(persisted.status, 0, persisted.stderr);
      assert.match(persisted.stdout, /pending=0/);
      database.exec(
        app === "homehub"
          ? "UPDATE integration_connection SET secret_blob='PRIVATE-STORED-VALUE'"
          : "UPDATE users SET coingecko_api_key='suite-secret:v1:PRIVATE-STORED-VALUE'",
      );
      const failed = run("--apply", "--backup-confirmed");
      assert.equal(failed.status, 1);
      assert.doesNotMatch(failed.stderr + failed.stdout, /PRIVATE-STORED-VALUE|plaintext-test-key/);
      assert.doesNotMatch(failed.stderr + failed.stdout, new RegExp(key.toString("hex")));
    });
  });
});

describe("PostgreSQL and MySQL migration driver contracts", () => {
  it("rechecks table engines under metadata locks before the first write", async () => {
    let checks = 0;
    const calls: string[] = [];
    const adapter = await openSecretsDatabase("mysql://dummy/fixture", true, {
      mysql: async () => ({
        query: async (sql: string) => {
          calls.push(sql);
          return [{ affectedRows: 0 }];
        },
        execute: async (sql: string) => {
          calls.push(sql);
          if (sql.includes("information_schema.TABLES"))
            return [[{ ENGINE: ++checks === 1 ? "InnoDB" : "MyISAM" }]];
          if (sql.includes("information_schema.COLUMNS"))
            return [
              [
                {
                  COLUMN_NAME: "value",
                  DATA_TYPE: "text",
                  CHARACTER_MAXIMUM_LENGTH: 65535,
                  CHARACTER_OCTET_LENGTH: 65535,
                },
              ],
            ];
          return [[{ id: 1, value: "plain" }]];
        },
        end: async () => {},
      }),
    });
    try {
      await assert.rejects(
        migrateSecrets(adapter, { ...manifest, legacy: "finapp" }, key, true),
        /InnoDB/,
      );
      assert.equal(checks, 2);
      assert.ok(calls.includes("ROLLBACK"));
      assert.ok(!calls.includes("COMMIT"));
      assert.ok(!calls.some((sql) => sql.startsWith("UPDATE")));
    } finally {
      await adapter.close();
    }
  });
  it("MySQL preflights actual TEXT capacity before non-strict drivers can truncate ciphertext", async () => {
    const iv = Buffer.alloc(12, 3);
    const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
    const body = Buffer.concat([cipher.update("a".repeat(49114)), cipher.final()]);
    const homehubLegacy = Buffer.concat([iv, body, cipher.getAuthTag()]).toString("base64");
    assert.ok(homehubLegacy.length < 65535);
    for (const [legacy, value] of [
      ["homehub", homehubLegacy],
      ["finapp", "p".repeat(50000)],
    ]) {
      const calls: string[] = [];
      let stored = value;
      const adapter = await openSecretsDatabase("mysql://dummy/fixture", true, {
        mysql: async () => ({
          query: async (sql: string) => {
            calls.push(sql);
            return [{ affectedRows: 0 }];
          },
          execute: async (sql: string, params: unknown[]) => {
            assert.doesNotMatch(sql, /^(BEGIN|COMMIT|ROLLBACK)$/);
            calls.push(sql);
            if (sql.includes("information_schema.TABLES")) return [[{ ENGINE: "InnoDB" }]];
            if (sql.includes("information_schema.COLUMNS"))
              return [
                [
                  {
                    COLUMN_NAME: "value",
                    DATA_TYPE: "text",
                    CHARACTER_MAXIMUM_LENGTH: 65535,
                    CHARACTER_OCTET_LENGTH: 65535,
                  },
                ],
              ];
            if (sql.startsWith("SELECT")) return [[{ id: 1, value: stored }]];
            // Simulate non-strict MySQL: a too-long assignment succeeds after silent truncation.
            if (sql.startsWith("UPDATE")) {
              stored = String(params[0]).slice(0, 65535);
              return [{ affectedRows: 1 }];
            }
            return [{ affectedRows: 0 }];
          },
          end: async () => {},
        }),
      });
      try {
        await assert.rejects(
          migrateSecrets(adapter, { ...manifest, legacy }, key, true),
          /capacity/,
        );
        assert.equal(stored, value);
        assert.ok(calls.includes("ROLLBACK"));
        assert.ok(!calls.includes("COMMIT"));
        assert.ok(!calls.some((sql) => sql.startsWith("UPDATE")));
      } finally {
        await adapter.close();
      }
    }
  });
  for (const metadata of [
    [],
    [
      {
        COLUMN_NAME: "value",
        DATA_TYPE: "blob",
        CHARACTER_MAXIMUM_LENGTH: null,
        CHARACTER_OCTET_LENGTH: null,
      },
    ],
    [
      {
        COLUMN_NAME: "value",
        DATA_TYPE: "text",
        CHARACTER_MAXIMUM_LENGTH: 65535,
        CHARACTER_OCTET_LENGTH: null,
      },
    ],
  ]) {
    it("MySQL fails closed for missing columns or unsupported capacity metadata", async () => {
      const calls: string[] = [];
      const adapter = await openSecretsDatabase("mysql://dummy/fixture", true, {
        mysql: async () => ({
          query: async (sql: string) => {
            calls.push(sql);
            return [{ affectedRows: 0 }];
          },
          execute: async (sql: string) => {
            assert.doesNotMatch(sql, /^(BEGIN|COMMIT|ROLLBACK)$/);
            calls.push(sql);
            if (sql.includes("information_schema.TABLES")) return [[{ ENGINE: "InnoDB" }]];
            if (sql.includes("information_schema.COLUMNS")) return [metadata];
            if (sql.startsWith("SELECT")) return [[{ id: 1, value: "plain" }]];
            return [{ affectedRows: 0 }];
          },
          end: async () => {},
        }),
      });
      try {
        await assert.rejects(
          migrateSecrets(adapter, { ...manifest, legacy: "finapp" }, key, true),
          /storage/,
        );
        assert.ok(calls.includes("ROLLBACK"));
        assert.ok(!calls.includes("COMMIT"));
        assert.ok(!calls.some((sql) => sql.startsWith("UPDATE")));
      } finally {
        await adapter.close();
      }
    });
  }
  it("rejects non-transactional MySQL tables before beginning or changing rows", async () => {
    const calls: string[] = [];
    const adapter = await openSecretsDatabase("mysql://dummy/fixture", true, {
      mysql: async () => ({
        execute: async (sql: string) => {
          calls.push(sql);
          return [[{ ENGINE: "MyISAM" }]];
        },
        end: async () => {},
      }),
    });
    try {
      await assert.rejects(migrateSecrets(adapter, manifest, key, true), /InnoDB/);
      assert.equal(calls.length, 1);
      assert.match(calls[0], /information_schema/);
    } finally {
      await adapter.close();
    }
  });
  for (const dialect of ["pg", "mysql"] as const) {
    it(`${dialect}: parameterizes writes, locks reads, compares full values and closes`, async () => {
      const calls: { sql: string; params: unknown[] }[] = [];
      let closed = false;
      const query = async (sql: string, params: unknown[] = []) => {
        calls.push({ sql, params });
        if (sql.includes("information_schema.TABLES")) return [{ ENGINE: "InnoDB" }];
        if (sql.includes("information_schema.COLUMNS"))
          return [
            {
              COLUMN_NAME: "value",
              DATA_TYPE: "text",
              CHARACTER_MAXIMUM_LENGTH: 65535,
              CHARACTER_OCTET_LENGTH: 65535,
            },
          ];
        if (sql.startsWith("SELECT")) return [{ id: 7, value: "plain" }];
        return { rowCount: 1, affectedRows: 1 };
      };
      const drivers =
        dialect === "pg"
          ? {
              pg: class {
                async connect() {}
                async query(sql: string, params: unknown[]) {
                  const result = await query(sql, params);
                  return Array.isArray(result) ? { rows: result } : result;
                }
                async end() {
                  closed = true;
                }
              },
            }
          : {
              mysql: async () => ({
                query: async (sql: string) => [await query(sql)],
                execute: async (sql: string, params: unknown[]) => {
                  assert.doesNotMatch(sql, /^(BEGIN|COMMIT|ROLLBACK)$/);
                  return [await query(sql, params)];
                },
                end: async () => {
                  closed = true;
                },
              }),
            };
      const adapter = await openSecretsDatabase(
        `${dialect === "pg" ? "postgres" : "mysql"}://dummy/fixture`,
        true,
        drivers,
      );
      try {
        assert.equal(
          (await migrateSecrets(adapter, { ...manifest, legacy: "finapp" }, key, true)).applied,
          1,
        );
        assert.ok(calls.some((call) => call.sql.endsWith("FOR UPDATE")));
        const update = calls.find((call) => call.sql.startsWith("UPDATE"));
        assert.ok(update);
        assert.equal(update.params[1], 7);
        assert.equal(update.params[2], "plain");
        assert.doesNotMatch(update.sql, /plain/);
        assert.match(
          update.sql,
          dialect === "mysql" ? /BINARY `value` = BINARY \?/ : /"value" = \$3/,
        );
        assert.ok(calls.some((call) => call.sql === "COMMIT"));
      } finally {
        await adapter.close();
      }
      assert.equal(closed, true);
    });
  }
});
