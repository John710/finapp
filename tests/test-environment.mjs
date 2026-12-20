/** Unit workers get only dummy application settings and a directory owned by this process. */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const systemKeys = new Set([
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
]);

export function installTestEnvironment(root) {
  if (process.env.DATABASE_URL || process.env.DATABASE_URL_FILE) {
    throw new Error(
      "Unit tests refuse inherited DATABASE_URL or DATABASE_URL_FILE; unset them before running tests. Use the separate disposable database contracts for SQL integration.",
    );
  }
  const config = JSON.parse(readFileSync(path.join(root, "tests/environment.json"), "utf8"));
  if (
    !config.defaults ||
    typeof config.defaults !== "object" ||
    Array.isArray(config.defaults) ||
    Object.values(config.defaults).some((value) => typeof value !== "string") ||
    Object.keys(config.defaults).some((key) =>
      /^(?:DATABASE_URL|DATA_DIR|MEDIA_ROOT)(?:_FILE)?$/.test(key),
    )
  ) {
    throw new Error("Invalid unit environment defaults");
  }
  const directory = mkdtempSync(path.join(os.tmpdir(), "suite-unit-"));
  // Keep the OS/Node runner environment, never the application's production secrets, URLs or policy.
  for (const key of Object.keys(process.env)) {
    if (!systemKeys.has(key) && !key.startsWith("NODE_")) delete process.env[key];
  }
  Object.assign(process.env, config.defaults, {
    NODE_ENV: "test",
    DATABASE_URL: `file:${path.join(directory, "test.db")}`,
    DATA_DIR: directory,
    MEDIA_ROOT: path.join(directory, "media"),
  });
  // The target comes only from mkdtempSync, never an inherited path or database URL.
  process.once("exit", () => rmSync(directory, { recursive: true, force: true }));
  return directory;
}
