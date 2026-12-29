import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const image = process.argv[2];
assert.ok(image, "An isolated test image is required");
const app = JSON.parse(fs.readFileSync("package.json", "utf8")).name;
const name = `suite-runtime-${app}-${process.pid}`;
function docker(args) {
  return execFileSync("docker", args, { encoding: "utf8" }).trim();
}
const user = docker(["image", "inspect", "--format", "{{.Config.User}}", image]);
assert.ok(user && !/^(?:root|0)(?::|$)/.test(user), "Runtime must default to a non-root user");
const env = {
  AUTH_SECRET: "fixture-secret-0123456789abcdef0123456789",
  BETTER_AUTH_SECRET: "fixture-secret-0123456789abcdef0123456789",
  APP_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
  ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("hex"),
  AGENT_TOKEN: "fixture-agent-token",
  DATABASE_URL: "file:/tmp/suite-runtime.db",
  DATA_DIR: "/tmp/suite-data",
  MEDIA_ROOT: "/tmp/media",
  BASE_URL: "http://localhost:3000",
  BETTER_AUTH_URL: "http://localhost:3000",
};

// Every mount below is a newly created disposable fixture, never an operator's data.
const directory = fs.mkdtempSync(path.join(os.tmpdir(), "suite-container-data-"));
const storedKey = path.join(directory, "key");
const legacyBytes = "preserved-existing-key-bytes";
fs.writeFileSync(storedKey, legacyBytes, { mode: 0o600 });
try {
  if (app !== "homebro") {
    const result = spawnFixture(
      "readonly",
      { ...env, DATA_DIR: "/legacy", DATABASE_URL: "file:/legacy/existing.db" },
      ["--mount", `type=bind,src=${directory},dst=/legacy,readonly`],
    );
    assert.notEqual(result.status, 0, "Read-only legacy data must stop before startup mutation");
    assert.match(result.stderr, /Data directory is not writable/);
    assert.equal(fs.readFileSync(storedKey, "utf8"), legacyBytes);
  }
  const variable =
    app === "homehub"
      ? "APP_ENCRYPTION_KEY"
      : app === "finapp" || app === "fitapp"
        ? "ENCRYPTION_KEY"
        : app === "familee"
          ? "BETTER_AUTH_SECRET"
          : "AGENT_TOKEN";
  const keyName = app === "familee" ? ".better-auth-secret" : ".encryption-key";
  const persisted = path.join(directory, keyName);
  fs.renameSync(storedKey, persisted);
  fs.chmodSync(directory, 0o777);
  fs.chmodSync(persisted, 0);
  const settings = {
    ...env,
    DATA_DIR: "/legacy",
    [variable]: "",
    ...(app === "homebro" ? { AGENT_TOKEN_FILE: `/legacy/${keyName}` } : {}),
  };
  const result = spawnFixture("unreadable-key", settings, [
    "--mount",
    `type=bind,src=${directory},dst=/legacy`,
  ]);
  assert.notEqual(result.status, 0, "Unreadable existing secret must not be replaced");
  assert.match(
    result.stderr,
    app === "homebro" ? /Cannot read AGENT_TOKEN_FILE/ : /Cannot load or create/,
  );
  fs.chmodSync(persisted, 0o600);
  assert.equal(fs.readFileSync(persisted, "utf8"), legacyBytes);
  assert.deepEqual(fs.readdirSync(directory), [keyName]);
} finally {
  fs.rmSync(directory, { recursive: true, force: true });
}

function spawnFixture(suffix, settings, mounts) {
  const fixtureName = `${name}-${suffix}`;
  try {
    return spawnSync(
      "docker",
      [
        "run",
        "--rm",
        "--name",
        fixtureName,
        "--network",
        "none",
        "--cap-drop",
        "ALL",
        "--security-opt",
        "no-new-privileges:true",
        ...mounts,
        ...Object.entries(settings).flatMap(([key, value]) => ["--env", `${key}=${value}`]),
        image,
      ],
      { encoding: "utf8", timeout: 20000 },
    );
  } finally {
    try {
      docker(["stop", "--time", "5", fixtureName]);
    } catch {
      /* Expected failures have already exited and were removed. */
    }
  }
}
try {
  docker([
    "run",
    "--rm",
    "--detach",
    "--name",
    name,
    "--network",
    "none",
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges:true",
    ...Object.entries(env).flatMap(([key, value]) => ["--env", `${key}=${value}`]),
    image,
  ]);
  let ready = false;
  for (let i = 0; i < 90; i++) {
    const state = docker([
      "inspect",
      "--format",
      "{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}",
      name,
    ]);
    if (state.includes("healthy") && !state.includes("unhealthy")) {
      ready = true;
      break;
    }
    assert.ok(state.startsWith("running"), "Container exited before becoming healthy");
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  assert.ok(ready, "Container healthcheck did not become healthy");
  console.log(`${app}: non-root image starts with all capabilities dropped and becomes healthy`);
} finally {
  try {
    docker(["stop", "--time", "10", name]);
  } catch {
    /* Already stopped and automatically removed. */
  }
}
