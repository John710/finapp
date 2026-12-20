/** Real child processes prove worker isolation without importing application modules or databases. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const environment = pathToFileURL(path.join(root, "tests/test-environment.mjs")).href;
const directory = mkdtempSync(path.join(os.tmpdir(), "suite-harness-contract-"));
after(() => rmSync(directory, { recursive: true, force: true }));
const setup = `const {installTestEnvironment}=await import(${JSON.stringify(environment)}); const directory=installTestEnvironment(${JSON.stringify(root)});`;
function child(script, extra = {}) {
  return spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: root,
    timeout: 10_000,
    encoding: "utf8",
    env: { PATH: process.env.PATH ?? "", SYSTEMROOT: process.env.SYSTEMROOT ?? "", ...extra },
  });
}

describe("shared unit worker environment", () => {
  it("refuses inherited database URLs and secret-file references without exposing values", () => {
    for (const key of ["DATABASE_URL", "DATABASE_URL_FILE"]) {
      const result = child(setup, { [key]: "PRIVATE_PRODUCTION_VALUE" });
      assert.equal(result.status, 1);
      assert.match(result.stderr, /Unit tests refuse inherited/);
      assert.doesNotMatch(result.stderr, /PRIVATE_PRODUCTION_VALUE/);
    }
  });

  it("discards application secrets, OIDC settings and network policy; owns and cleans all output paths", () => {
    const result = child(`${setup} console.log(JSON.stringify({directory,env:process.env}));`, {
      OIDC_ISSUER: "https://production.invalid",
      OIDC_CLIENT_SECRET: "PRIVATE_VALUE",
      AUTH_SECRET_FILE: "/production-secret",
      ALLOW_PRIVATE_NETWORKS: "true",
      DATA_DIR: "/production-data",
      MEDIA_ROOT: "/production-media",
    });
    assert.equal(result.status, 0, result.stderr);
    const output = JSON.parse(result.stdout);
    assert.equal(output.env.NODE_ENV, "test");
    assert.equal(output.env.DATA_DIR, output.directory);
    assert.equal(output.env.MEDIA_ROOT, path.join(output.directory, "media"));
    assert.equal(output.env.DATABASE_URL, `file:${path.join(output.directory, "test.db")}`);
    assert.equal(output.env.OIDC_ISSUER, undefined);
    assert.equal(output.env.OIDC_CLIENT_SECRET, undefined);
    assert.equal(output.env.AUTH_SECRET_FILE, undefined);
    assert.notEqual(output.env.ALLOW_PRIVATE_NETWORKS, "true");
    assert.doesNotMatch(result.stdout, /PRIVATE_VALUE|production-data|production-media/);
    assert.equal(existsSync(output.directory), false);
  });

  it("gives different processes different databases and removes written SQLite sidecars", () => {
    const script = `${setup} const fs=await import('node:fs'); const path=await import('node:path'); for(const name of ['test.db','test.db-wal','test.db-shm'])fs.writeFileSync(path.join(directory,name),'fixture'); console.log(directory);`;
    const first = child(script);
    const second = child(script);
    assert.equal(first.status, 0, first.stderr);
    assert.equal(second.status, 0, second.stderr);
    assert.notEqual(first.stdout.trim(), second.stdout.trim());
    assert.equal(existsSync(first.stdout.trim()), false);
    assert.equal(existsSync(second.stdout.trim()), false);
  });

  it("initializes a real Node test worker and refuses an unsafe runner environment", () => {
    const test = path.join(directory, "worker.test.mjs");
    writeFileSync(
      test,
      "import assert from 'node:assert/strict'; import {test} from 'node:test'; test('worker',()=>{assert.equal(process.env.NODE_ENV,'test');assert.match(process.env.DATABASE_URL,/suite-unit-/);});\n",
    );
    const run = (extra = {}) =>
      spawnSync(
        process.execPath,
        ["--import", path.join(root, "tests/loader.mjs"), "--test", test],
        {
          cwd: root,
          timeout: 15_000,
          encoding: "utf8",
          env: { PATH: process.env.PATH ?? "", SYSTEMROOT: process.env.SYSTEMROOT ?? "", ...extra },
        },
      );
    const safe = run();
    assert.equal(safe.status, 0, safe.stderr + safe.stdout);
    const unsafe = run({ DATABASE_URL: "PRIVATE_PRODUCTION_VALUE" });
    assert.notEqual(unsafe.status, 0);
    assert.match(unsafe.stderr + unsafe.stdout, /Unit tests refuse inherited/);
    assert.doesNotMatch(unsafe.stderr + unsafe.stdout, /PRIVATE_PRODUCTION_VALUE/);
  });
});
