import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { ensurePersistedSecret, loadSecretFiles } from "../scripts/runtime-env.mjs";
import { fixtureChildEnvironment } from "../scripts/test-databases.mjs";

const directories = [];
function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "suite-runtime-env-"));
  directories.push(dir);
  return dir;
}
afterEach(() => {
  for (const directory of directories.splice(0)) {
    for (const entry of fs.readdirSync(directory)) fs.unlinkSync(path.join(directory, entry));
    fs.rmdirSync(directory);
  }
  delete process.env.SUITE_TEST_SECRET;
});

describe("Docker file secrets and persisted keys", () => {
  it("SQL fixture children receive only OS settings, dummy credentials and explicit fixture DSNs", () => {
    const source = {
      PATH: "fixture-path",
      HOME: "fixture-home",
      DATABASE_URL: "production-sentinel",
      DATABASE_URL_FILE: "production-file",
      AUTH_SECRET_FILE: "production-auth",
      ENCRYPTION_KEY_FILE: "production-key",
      OIDC_ISSUER: "production-issuer",
      OIDC_CLIENT_SECRET_FILE: "production-oidc",
      ALLOW_PRIVATE_NETWORKS: "true",
      ALLOWED_HOSTS: "production-network",
      DOCKER_HOST: "production-docker",
      NODE_OPTIONS: "--import=production-preload",
      PGPASSWORD: "production-password",
    };
    assert.deepEqual(
      fixtureChildEnvironment(
        { AUTH_SECRET: "dummy" },
        { DATABASE_URL: "fixture-dsn", TEST_DB_URL: "fixture-dsn" },
        source,
      ),
      {
        PATH: "fixture-path",
        HOME: "fixture-home",
        NODE_ENV: "test",
        AUTH_SECRET: "dummy",
        DATABASE_URL: "fixture-dsn",
        TEST_DB_URL: "fixture-dsn",
      },
    );
  });
  it("preserves meaningful bytes and removes only one terminal line ending", () => {
    const file = path.join(fixture(), "input");
    fs.writeFileSync(file, " secret with spaces \r\n");
    const env = { KEY_FILE: file, KEY: "" };
    loadSecretFiles(["KEY"], env);
    assert.equal(env.KEY, " secret with spaces ");
    assert.throws(
      () => loadSecretFiles(["KEY"], { KEY_FILE: file, KEY: "raw" }),
      /either KEY or KEY_FILE/,
    );
    const raw = { KEY: " raw value " };
    loadSecretFiles(["KEY"], raw);
    assert.equal(raw.KEY, " raw value ");
  });
  it("rejects unreadable, missing, oversized and empty files without printing their content", () => {
    const directory = fixture(),
      file = path.join(directory, "key");
    for (const value of ["", "\n", "\r\n", "   \n", "\t \r\n", "\n \n", "x".repeat(1048577)]) {
      fs.writeFileSync(file, value);
      assert.throws(() => loadSecretFiles(["KEY"], { KEY_FILE: file }), /KEY_FILE/);
    }
    assert.throws(
      () => loadSecretFiles(["KEY"], { KEY_FILE: path.join(directory, "absent") }),
      /KEY_FILE/,
    );
    assert.throws(() => loadSecretFiles(["KEY"], { KEY_FILE: directory }), /KEY_FILE/);
  });
  it("rejects a whitespace-only file before startup can generate a different key", () => {
    const directory = fixture(),
      input = path.join(directory, "input");
    fs.writeFileSync(input, "  \r\n");
    const helper = new URL("../scripts/runtime-env.mjs", import.meta.url).href;
    const code = `import {loadSecretFiles,ensurePersistedSecret} from ${JSON.stringify(helper)};loadSecretFiles(['SUITE_TEST_SECRET']);ensurePersistedSecret('SUITE_TEST_SECRET','generated-key',${JSON.stringify(directory)},()=> 'replacement-key');`;
    const result = spawnSync(process.execPath, ["--input-type=module", "-e", code], {
      encoding: "utf8",
      env: { SUITE_TEST_SECRET_FILE: input },
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /SUITE_TEST_SECRET_FILE is empty/);
    assert.deepEqual(fs.readdirSync(directory), ["input"]);
    assert.equal(fs.readFileSync(input, "utf8"), "  \r\n");
  });
  it("retains existing key bytes and existing raw env selection", () => {
    const dir = fixture();
    fs.writeFileSync(path.join(dir, "key"), "existing\n", { mode: 0o600 });
    ensurePersistedSecret("SUITE_TEST_SECRET", "key", dir, () => {
      throw new Error("must not generate");
    });
    assert.equal(process.env.SUITE_TEST_SECRET, "existing");
    process.env.SUITE_TEST_SECRET = " raw ";
    ensurePersistedSecret("SUITE_TEST_SECRET", "key", dir, () => "new");
    assert.equal(process.env.SUITE_TEST_SECRET, " raw ");
    assert.equal(fs.readFileSync(path.join(dir, "key"), "utf8"), "existing\n");
  });
  it("does not rotate an empty or unusable persisted secret", () => {
    const dir = fixture(),
      file = path.join(dir, "key");
    fs.writeFileSync(file, "");
    assert.throws(
      () => ensurePersistedSecret("SUITE_TEST_SECRET", "key", dir, () => "replacement"),
      /not replaced/,
    );
    assert.equal(fs.readFileSync(file, "utf8"), "");
  });
  it("publishes complete generated secrets and leaves no temporary files", () => {
    const dir = fixture();
    ensurePersistedSecret("SUITE_TEST_SECRET", "key", dir, () => "new-key");
    assert.equal(process.env.SUITE_TEST_SECRET, "new-key");
    assert.deepEqual(fs.readdirSync(dir), ["key"]);
    assert.equal(fs.statSync(path.join(dir, "key")).mode & 0o777, 0o600);
  });
  it("concurrent first starts retain one complete persisted key", async () => {
    const dir = fixture();
    const code = `import {ensurePersistedSecret} from ${JSON.stringify(new URL("../scripts/runtime-env.mjs", import.meta.url).href)};import {randomUUID} from 'node:crypto';ensurePersistedSecret('SUITE_TEST_SECRET','key',${JSON.stringify(dir)},()=>{Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,50);return randomUUID();});console.log(process.env.SUITE_TEST_SECRET);`;
    const values = await Promise.all(
      Array.from(
        { length: 5 },
        () =>
          new Promise((resolve, reject) => {
            const child = spawn(process.execPath, ["--input-type=module", "-e", code], {
              env: { ...process.env, SUITE_TEST_SECRET: "" },
            });
            let output = "",
              error = "";
            child.stdout.on("data", (value) => {
              output += value;
            });
            child.stderr.on("data", (value) => {
              error += value;
            });
            child.on("error", reject);
            child.on("close", (status) =>
              status === 0 ? resolve(output.trim()) : reject(new Error(error)),
            );
          }),
      ),
    );
    assert.equal(new Set(values).size, 1);
    assert.equal(fs.readFileSync(path.join(dir, "key"), "utf8"), values[0]);
    assert.deepEqual(fs.readdirSync(dir), ["key"]);
  });
  it("discovers nested TypeScript and JavaScript tests without shell globs", () => {
    const dir = fixture(),
      tests = path.join(dir, "tests");
    fs.mkdirSync(tests);
    fs.mkdirSync(path.join(tests, "nested"));
    const test = 'import {it} from "node:test";it("fixture",()=>{});';
    fs.writeFileSync(path.join(tests, "one.test.ts"), test);
    fs.writeFileSync(path.join(tests, "nested", "two.test.mjs"), test);
    const runner = path.resolve("scripts/test-unit.mjs");
    const child = spawnSync(process.execPath, [runner], {
      cwd: dir,
      env: process.env,
      encoding: "utf8",
    });
    fs.unlinkSync(path.join(tests, "one.test.ts"));
    fs.unlinkSync(path.join(tests, "nested", "two.test.mjs"));
    fs.rmdirSync(path.join(tests, "nested"));
    fs.rmdirSync(tests);
    assert.equal(child.status, 0, child.stderr);
    assert.match(child.stdout, /tests 2/);
  });
});
