import fs from "node:fs";
import path from "node:path";
import {
  decodeSecretKey,
  decryptLegacyFinapp,
  decryptLegacyHomehub,
  decryptVersionedSecret,
  encryptVersionedSecret,
  isVersionedSecret,
} from "../src/lib/secret-crypto.mjs";
import { loadSecretFiles } from "./runtime-env.mjs";

/** Shared explicit migration engine. Never imported by application startup. */
export async function migrateSecrets(adapter, manifest, key, apply = false) {
  let transaction = false;
  try {
    if (apply) {
      await adapter.assertTransactional?.(manifest.targets);
      await adapter.begin();
      transaction = true;
    }
    const changes = [];
    let unchanged = 0;
    for (const target of manifest.targets) {
      const rows = await adapter.read(target.table, target.columns, apply);
      // On MySQL, locking the table's rows also holds its metadata lock while
      // inspecting actual column capacities. Never rely on sql_mode to reject truncation.
      if (adapter.dialect === "mysql" && !adapter.columnLimits) {
        throw new Error("Missing storage capacity metadata");
      }
      const limits = adapter.columnLimits
        ? await adapter.columnLimits(target)
        : (target.limits ?? {});
      for (const row of rows) {
        for (const column of target.columns) {
          const value = row[column];
          if (value === null || value === undefined) continue;
          if (typeof value !== "string") throw new Error("Invalid secret storage type");
          let plaintext;
          if (isVersionedSecret(value)) {
            decryptVersionedSecret(value, key);
            unchanged++;
            continue;
          }
          if (manifest.legacy === "homehub") plaintext = decryptLegacyHomehub(value, key);
          else if (value.split(":").length === 3) plaintext = decryptLegacyFinapp(value, key);
          else plaintext = value;
          const next = encryptVersionedSecret(plaintext, key);
          const limit = limits[column];
          if (adapter.dialect !== "sqlite" && limit && next.length > limit) {
            throw new Error("A migrated secret exceeds the storage column capacity");
          }
          changes.push({ table: target.table, column, id: row.id, previous: value, next });
        }
      }
    }
    // Nothing is written until every cell has passed authentication and capacity checks.
    if (apply) {
      // Recheck engines after all locking reads: metadata locks now fence an
      // ALTER ENGINE that could have raced the early non-transactional-table check.
      await adapter.assertTransactional?.(manifest.targets);
      for (const change of changes) {
        if ((await adapter.update(change)) !== 1) throw new Error("Concurrent secret update");
      }
      await adapter.commit();
      transaction = false;
    }
    return { pending: changes.length, unchanged, applied: apply ? changes.length : 0 };
  } finally {
    if (transaction) await adapter.rollback();
  }
}

/** Only static application manifests supply identifiers; values always use parameters. */
function quote(identifier, dialect) {
  if (!/^[a-z_]+$/.test(identifier)) throw new Error("Invalid migration manifest");
  const delimiter = dialect === "mysql" ? "`" : '"';
  return delimiter + identifier + delimiter;
}

/** Exported for driver contract tests; the CLI always uses the existing runtime drivers. */
export async function openSecretsDatabase(url, apply, drivers = {}) {
  const dialect = /^(postgres|postgresql):\/\//.test(url)
    ? "pg"
    : /^mysql:\/\//.test(url)
      ? "mysql"
      : "sqlite";
  let connection;
  if (dialect === "sqlite") {
    const Database = drivers.sqlite ?? (await import("better-sqlite3")).default;
    connection = new Database(path.resolve(url.replace(/^file:/, "")), {
      readonly: !apply,
      fileMustExist: true,
    });
    connection.pragma("busy_timeout = 5000");
  } else if (dialect === "pg") {
    const Client = drivers.pg ?? (await import("pg")).Client;
    connection = new Client({ connectionString: url });
    await connection.connect();
  } else {
    const connect = drivers.mysql ?? (await import("mysql2/promise")).createConnection;
    connection = await connect(url);
  }
  const q = (name) => quote(name, dialect);
  const execute = async (sql, params = []) => {
    if (dialect === "sqlite") {
      const statement = connection.prepare(sql);
      return /^SELECT/.test(sql) ? statement.all(...params) : statement.run(...params);
    }
    if (dialect === "pg") return connection.query(sql, params);
    // MySQL's prepared-statement protocol does not support transaction control.
    const [result] = /^(BEGIN|COMMIT|ROLLBACK)$/.test(sql)
      ? await connection.query(sql)
      : await connection.execute(sql, params);
    return result;
  };
  return {
    dialect,
    async columnLimits(target) {
      if (dialect !== "mysql") return dialect === "sqlite" ? {} : (target.limits ?? {});
      const metadata = await execute(
        "SELECT COLUMN_NAME, DATA_TYPE, CHARACTER_MAXIMUM_LENGTH, CHARACTER_OCTET_LENGTH FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?",
        [target.table],
      );
      const limits = {};
      for (const column of target.columns) {
        const matches = metadata.filter((row) => row.COLUMN_NAME === column);
        const entry = matches[0];
        if (
          matches.length !== 1 ||
          !["char", "varchar", "tinytext", "text", "mediumtext", "longtext"].includes(
            entry.DATA_TYPE,
          )
        ) {
          throw new Error("Missing or unsupported secret storage column");
        }
        const characters = Number(entry.CHARACTER_MAXIMUM_LENGTH);
        const bytes = Number(entry.CHARACTER_OCTET_LENGTH);
        if (
          !Number.isSafeInteger(characters) ||
          characters <= 0 ||
          !Number.isSafeInteger(bytes) ||
          bytes <= 0
        ) {
          throw new Error("Missing or unsupported secret storage capacity");
        }
        // Versioned envelopes are ASCII, so both character and byte bounds apply directly.
        limits[column] = Math.min(characters, bytes);
      }
      return limits;
    },
    async assertTransactional(targets) {
      if (dialect !== "mysql") return;
      for (const target of targets) {
        const rows = await execute(
          "SELECT ENGINE FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?",
          [target.table],
        );
        if (rows.length !== 1 || rows[0].ENGINE !== "InnoDB") {
          throw new Error("Secret migration requires transactional InnoDB tables");
        }
      }
    },
    async begin() {
      if (dialect === "sqlite") connection.exec("BEGIN IMMEDIATE");
      else await execute("BEGIN");
    },
    async commit() {
      if (dialect === "sqlite") connection.exec("COMMIT");
      else await execute("COMMIT");
    },
    async rollback() {
      if (dialect === "sqlite") connection.exec("ROLLBACK");
      else await execute("ROLLBACK");
    },
    async read(table, columns, lock) {
      const sql = `SELECT ${["id", ...columns].map(q).join(", ")} FROM ${q(table)}${lock && dialect !== "sqlite" ? " FOR UPDATE" : ""}`;
      const result = await execute(sql);
      return dialect === "pg" ? result.rows : result;
    },
    async update({ table, column, id, previous, next }) {
      const placeholders = dialect === "pg" ? ["$1", "$2", "$3"] : ["?", "?", "?"];
      const equality =
        dialect === "mysql"
          ? `BINARY ${q(column)} = BINARY ${placeholders[2]}`
          : `${q(column)} = ${placeholders[2]}${dialect === "sqlite" ? " COLLATE BINARY" : ""}`;
      const result = await execute(
        `UPDATE ${q(table)} SET ${q(column)} = ${placeholders[0]} WHERE ${q("id")} = ${placeholders[1]} AND ${equality}`,
        [next, id, previous],
      );
      return dialect === "pg"
        ? result.rowCount
        : dialect === "mysql"
          ? result.affectedRows
          : result.changes;
    },
    async close() {
      if (dialect === "sqlite") connection.close();
      else await connection.end();
    },
  };
}

/** No environment schema, application imports, migrations or key generation here. */
export async function runSecretsMigration(manifest, args = process.argv.slice(2)) {
  let adapter;
  try {
    loadSecretFiles(["DATABASE_URL", manifest.keyVariable]);
    if (args.some((arg) => !["--apply", "--backup-confirmed"].includes(arg))) {
      throw new Error("Invalid arguments");
    }
    const apply = args.includes("--apply");
    if (apply && !args.includes("--backup-confirmed"))
      throw new Error("Backup acknowledgement required");
    const databaseUrl = process.env.DATABASE_URL ?? manifest.defaultDatabase;
    const sqlite = !/^(postgres|postgresql|mysql):\/\//.test(databaseUrl);
    const dataDir = process.env.DATA_DIR
      ? path.resolve(process.env.DATA_DIR)
      : sqlite
        ? path.dirname(path.resolve(databaseUrl.replace(/^file:/, "")))
        : path.resolve("data");
    // Match the existing entrypoint's persisted-file semantics; never trim an env key.
    const configured = process.env[manifest.keyVariable];
    const raw = configured?.trim()
      ? configured
      : fs.readFileSync(path.join(dataDir, ".encryption-key"), "utf8").trim();
    const key = decodeSecretKey(raw, manifest.keyEncoding, manifest.keyVariable);
    adapter = await openSecretsDatabase(databaseUrl, apply);
    const result = await migrateSecrets(adapter, manifest, key, apply);
    console.log(
      `[secrets] ${apply ? "applied" : "dry-run"}: pending=${result.pending}, current=${result.unchanged}, written=${result.applied}`,
    );
  } catch {
    // Driver errors can contain credentials, row data and connection URLs. Never echo them.
    console.error(
      "[secrets] Migration did not complete successfully. Verify the backup, current key, database, stored values, column capacity and arguments; re-run dry-run before retrying.",
    );
    process.exitCode = 1;
  } finally {
    if (adapter) {
      try {
        await adapter.close();
      } catch {
        console.error("[secrets] Database close failed.");
        process.exitCode = 1;
      }
    }
  }
}
