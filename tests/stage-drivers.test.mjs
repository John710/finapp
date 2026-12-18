import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";

it("stages the installed dependency closure with nested versions and missing optional packages", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "suite-driver-tree-"));
  const stage = path.resolve("scripts/stage-drivers.mjs");
  const root = path.join(directory, "node_modules");
  function pkg(relative, name, dependencies = {}, optionalDependencies = {}) {
    const target = path.join(root, relative);
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(
      path.join(target, "package.json"),
      JSON.stringify({
        name,
        version: "1.0.0",
        main: "index.cjs",
        dependencies,
        optionalDependencies,
      }),
    );
    fs.writeFileSync(path.join(target, "index.cjs"), "module.exports={};");
  }
  try {
    fs.writeFileSync(path.join(directory, "package.json"), JSON.stringify({ name: "fixture" }));
    pkg("entry", "entry", { nested: "1" }, { absent: "1" });
    pkg("nested", "nested");
    pkg("entry/node_modules/nested", "nested", { leaf: "1" });
    pkg("leaf", "leaf");
    const result = spawnSync(process.execPath, [stage, path.join(directory, "output"), "entry"], {
      cwd: directory,
      encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr);
    assert.ok(fs.existsSync(path.join(directory, "output/entry/node_modules/nested/package.json")));
    assert.ok(fs.existsSync(path.join(directory, "output/leaf/package.json")));
    assert.ok(!fs.existsSync(path.join(directory, "output/nested/package.json")));
    assert.ok(!fs.existsSync(path.join(directory, "output/absent")));
  } finally {
    // Every path is inside this test's newly created directory.
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
