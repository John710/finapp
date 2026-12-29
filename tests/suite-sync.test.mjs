/** The suite gate rejects drift and unsafe paths using disposable repository fixtures. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const directory = mkdtempSync(path.join(os.tmpdir(), "suite-source-contract-"));
const projects = ["homehub", "familee", "finapp", "fitapp", "homebro"];
const source = "export const value = 1;\n";
const hash = (value) => createHash("sha256").update(value).digest("hex");
const script = fileURLToPath(new URL("../scripts/check-suite.mjs", import.meta.url));
after(() => rmSync(directory, { recursive: true, force: true }));

function fixture() {
  const base = mkdtempSync(path.join(directory, "checkouts-"));
  const copies = {};
  for (const project of projects) {
    const root = path.join(base, project);
    mkdirSync(path.join(root, "scripts"), { recursive: true });
    writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: project }));
    copyFileSync(script, path.join(root, "scripts/check-suite.mjs"));
    if (project === "homebro") {
      writeFileSync(path.join(root, "server.mjs"), `// start\n${source}\n// end\n`);
      copies[project] = { path: "server.mjs", start: "export const", end: "// end" };
    } else {
      writeFileSync(path.join(root, "common.mjs"), source);
      copies[project] = "common.mjs";
    }
  }
  const manifest = { version: 1, files: [{ id: "common", sha256: hash(source), copies }] };
  for (const project of projects) {
    writeFileSync(
      path.join(base, project, "scripts/suite-files.json"),
      `${JSON.stringify(manifest)}\n`,
    );
  }
  const run = (...args) =>
    spawnSync(process.execPath, [path.join(base, "homehub/scripts/check-suite.mjs"), ...args], {
      encoding: "utf8",
      timeout: 10_000,
      // The checker is independent of every application environment and loader.
      env: { PATH: process.env.PATH ?? "", SYSTEMROOT: process.env.SYSTEMROOT ?? "" },
    });
  const peers = projects
    .filter((project) => project !== "homehub")
    .flatMap((project) => ["--peer", `${project}=${path.join(base, project)}`]);
  return { base, run, peers, manifest };
}

describe("copied suite source gate", () => {
  it("compares designated labels without hashing unrelated application messages", () => {
    const { base, run, manifest } = fixture();
    manifest.files.push({
      id: "shared-labels",
      sha256: hash('{"close":"Close","save":"Save"}'),
      copies: Object.fromEntries(
        projects.map((project) => [project, { path: "en.json", jsonPath: ["common"] }]),
      ),
    });
    const target = path.join(base, "homehub/en.json");
    const manifestFile = path.join(base, "homehub/scripts/suite-files.json");
    writeFileSync(manifestFile, JSON.stringify(manifest));
    writeFileSync(
      target,
      JSON.stringify({ common: { save: "Save", close: "Close" }, domain: "Own text" }),
    );
    assert.equal(run().status, 0);
    writeFileSync(target, JSON.stringify({ common: { save: "Changed", close: "Close" } }));
    assert.match(run().stderr, /shared-labels/);
  });

  it("checks a checkout alone and all peers, including the single-file agent region", () => {
    const { run, peers } = fixture();
    assert.equal(run().status, 0);
    const checked = run(...peers);
    assert.equal(checked.status, 0, checked.stderr);
    assert.match(checked.stdout, /5 copies/);
  });

  it("fails on source drift or peer manifest drift", () => {
    const { base, run, peers } = fixture();
    writeFileSync(path.join(base, "finapp/common.mjs"), "export const value = 2;\n");
    assert.match(run(...peers).stderr, /finapp differs/);
    writeFileSync(path.join(base, "finapp/common.mjs"), source);
    writeFileSync(path.join(base, "familee/scripts/suite-files.json"), "{}\n");
    assert.match(run(...peers).stderr, /manifests differ/);
  });

  it("normalizes checkout line endings without ignoring source whitespace", () => {
    const { base, run } = fixture();
    const target = path.join(base, "homehub/common.mjs");
    writeFileSync(target, source.replaceAll("\n", "\r\n"));
    assert.equal(run().status, 0);
    writeFileSync(target, source.replace("value", " value"));
    assert.equal(run().status, 1);
  });

  it("refuses an incomplete or divergent refresh before replacing any manifest", () => {
    const { base, run, peers } = fixture();
    const target = path.join(base, "homehub/scripts/suite-files.json");
    const before = readFileSync(target, "utf8");
    assert.match(run("--refresh").stderr, /all five/);
    writeFileSync(path.join(base, "finapp/common.mjs"), "different\n");
    assert.match(run("--refresh", ...peers).stderr, /copies differ/);
    assert.equal(readFileSync(target, "utf8"), before);
  });

  it("refreshes identical changes in all five copies and subsequently checks them", () => {
    const { base, run, peers } = fixture();
    const changed = source.replace("1", "2");
    for (const project of projects) {
      const target = project === "homebro" ? "server.mjs" : "common.mjs";
      writeFileSync(
        path.join(base, project, target),
        project === "homebro" ? `${changed}// end\n` : changed,
      );
    }
    const updated = run("--refresh", ...peers);
    assert.equal(updated.status, 0, updated.stderr);
    assert.equal(run(...peers).status, 0);
    const manifests = projects.map((project) =>
      readFileSync(path.join(base, project, "scripts/suite-files.json"), "utf8"),
    );
    assert.equal(new Set(manifests).size, 1);
  });

  it("rejects duplicate region markers and symlinks that escape a repository", () => {
    const { base, run, peers } = fixture();
    const agent = path.join(base, "homebro/server.mjs");
    writeFileSync(agent, `${source}// end\n${source}// end\n`);
    assert.match(run(...peers).stderr, /exactly once/);
    const outside = path.join(base, "outside.mjs");
    writeFileSync(outside, source);
    const target = path.join(base, "homehub/common.mjs");
    rmSync(target);
    symlinkSync(outside, target);
    assert.match(run().stderr, /escapes/);
  });
});
