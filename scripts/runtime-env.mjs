import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/** Load explicitly supported Docker secrets. Keep this function identical in the suite. */
// suite:file-secrets:start
export function loadSecretFiles(names, target = process.env) {
  for (const name of names) {
    const file = target[`${name}_FILE`];
    if (!file?.trim()) continue;
    if (target[name]?.trim()) throw new Error(`[env] Configure either ${name} or ${name}_FILE`);
    let value;
    try {
      const stat = fs.statSync(file);
      if (!stat.isFile() || stat.size > 1048576) throw new Error("Invalid secret file");
      value = fs.readFileSync(file, "utf8").replace(/\r?\n$/, "");
    } catch {
      throw new Error(`[env] Cannot read ${name}_FILE`);
    }
    if (value.trim().length === 0) throw new Error(`[env] ${name}_FILE is empty`);
    target[name] = value;
  }
}
// suite:file-secrets:end

/** Never repair ownership or replace an unreadable existing volume automatically. */
export function requireWritableDirectory(directory) {
  try {
    fs.mkdirSync(directory, { recursive: true });
    fs.accessSync(directory, fs.constants.R_OK | fs.constants.W_OK | fs.constants.X_OK);
  } catch {
    throw new Error(
      "[startup] Data directory is not writable by the runtime user; prepare its ownership or configure the container user. Existing data was not replaced.",
    );
  }
}

export function requireWritableDatabase(file) {
  try {
    if (fs.existsSync(file)) fs.accessSync(file, fs.constants.R_OK | fs.constants.W_OK);
  } catch {
    throw new Error(
      "[startup] SQLite database is not writable by the runtime user; prepare its ownership or configure the container user. Existing data was not replaced.",
    );
  }
}

/** Preserve persisted-key file semantics; publish a complete new key without replacing a winner. */
export function ensurePersistedSecret(name, fileName, directory, generate) {
  if (process.env[name]?.trim()) return;
  const file = path.join(directory, fileName);
  let temporary;
  try {
    if (!fs.existsSync(file)) {
      temporary = path.join(directory, `.secret-${randomUUID()}.tmp`);
      fs.writeFileSync(temporary, generate(), { mode: 0o600, flag: "wx" });
      try {
        fs.linkSync(temporary, file);
      } catch (error) {
        if (error.code !== "EEXIST") throw error;
      }
    }
    const value = fs.readFileSync(file, "utf8").trim();
    if (!value) throw new Error("Empty persisted secret");
    process.env[name] = value;
  } catch {
    throw new Error(
      `[startup] Cannot load or create ${name}; verify the existing data volume and its ownership. Existing secrets were not replaced.`,
    );
  } finally {
    if (temporary && fs.existsSync(temporary)) fs.unlinkSync(temporary);
  }
}
