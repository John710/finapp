/** Shared suite environment, startup and real Next header contracts on isolated child processes. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  oidcConfigured,
  optionalHttpUrl,
  optionalTrimmed,
  parsePositiveInteger,
} from "../src/lib/env-parsers.mjs";
import { suiteSecurityHeaders } from "../src/lib/security-headers.mjs";
import { invalidIntegers, validIntegers } from "./env-contract-vectors.mjs";

const project = JSON.parse(readFileSync("package.json", "utf8")).name as
  | "homehub"
  | "familee"
  | "finapp"
  | "fitapp";
function child(script: string, extra: Record<string, string> = {}, args: string[] = []) {
  return spawnSync(process.execPath, [...args, "--input-type=module", "-e", script], {
    encoding: "utf8",
    timeout: 15_000,
    env: {
      PATH: process.env.PATH ?? "",
      NODE_ENV: "test",
      AUTH_SECRET: "test-secret-0123456789abcdef0123456789",
      BETTER_AUTH_SECRET: "test-secret-0123456789abcdef0123456789",
      ENCRYPTION_KEY: "ab".repeat(32),
      ...extra,
    },
  });
}
function importEnv(extra: Record<string, string> = {}) {
  return child(
    'const m=await import("./src/lib/env.ts"); console.log(JSON.stringify({env:m.env,enabled:m.oidcEnabled,name:m.oidcProviderName}));',
    extra,
  );
}
function decoded(result: ReturnType<typeof child>) {
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout.trim().split("\n").at(-1) ?? "{}");
}

describe("shared integer parsing", () => {
  for (const [value, expected] of validIntegers) {
    it(`accepts decimal/default ${JSON.stringify(value)}`, () => {
      assert.equal(parsePositiveInteger(value, 10, "PORT", 65535), expected);
    });
  }
  for (const value of invalidIntegers) {
    it(`rejects ${JSON.stringify(value)} without echoing it`, () => {
      assert.throws(() => parsePositiveInteger(value, 10, "PORT"), /PORT must be an integer/);
    });
  }
  it("enforces each field's upper bound and never logs an invalid value", () => {
    assert.throws(() => parsePositiveInteger("65536", 10, "PORT", 65535));
    assert.throws(() => parsePositiveInteger("2147483648", 10, "TIMEOUT", 2147483647));
    assert.throws(
      () => parsePositiveInteger("PRIVATE_INPUT_VALUE", 10, "PORT"),
      (error) => {
        assert.ok(error instanceof Error);
        assert.match(error.message, /PORT/);
        assert.doesNotMatch(error.message, /PRIVATE_INPUT_VALUE/);
        return true;
      },
    );
  });
});

describe("shared optional OIDC settings", () => {
  it("normalizes whitespace and validates HTTP issuers without changing URL spelling", () => {
    assert.equal(optionalTrimmed("  "), undefined);
    assert.equal(optionalTrimmed(" label "), "label");
    assert.equal(
      optionalHttpUrl(" https://id.example/realm ", "OIDC_ISSUER"),
      "https://id.example/realm",
    );
    for (const value of ["ftp://id.example", "not a URL"])
      assert.throws(() => optionalHttpUrl(value, "OIDC_ISSUER"), /OIDC_ISSUER must be an http/);
    assert.equal(oidcConfigured({}), false);
    assert.equal(
      oidcConfigured({
        OIDC_ISSUER: "https://id.example",
        OIDC_CLIENT_ID: "id",
        OIDC_CLIENT_SECRET: "secret",
      }),
      true,
    );
    assert.throws(() => oidcConfigured({ OIDC_CLIENT_ID: "id" }), /must be set together/);
  });
  it("applies the same normalization through the application's actual env module", () => {
    const result = decoded(
      importEnv({
        OIDC_ISSUER: " https://id.example/realm ",
        OIDC_CLIENT_ID: " id ",
        OIDC_CLIENT_SECRET: " secret ",
        OIDC_PROVIDER_NAME: " Login ",
      }),
    );
    assert.equal(result.enabled, true);
    assert.equal(result.env.OIDC_ISSUER, "https://id.example/realm");
    assert.equal(result.env.OIDC_CLIENT_ID, "id");
    assert.equal(result.env.OIDC_CLIENT_SECRET, "secret");
    assert.equal(result.name, "Login");
    const blank = decoded(
      importEnv({
        OIDC_ISSUER: " ",
        OIDC_CLIENT_ID: " ",
        OIDC_CLIENT_SECRET: " ",
        OIDC_PROVIDER_NAME: " ",
      }),
    );
    assert.equal(blank.enabled, false);
    assert.equal(blank.name, "OIDC");
  });
  it("rejects partial or malformed app configuration without disclosing supplied secrets", () => {
    const cases: Record<string, string>[] = [
      { OIDC_CLIENT_SECRET: "PRIVATE_INPUT_VALUE" },
      { OIDC_ISSUER: "PRIVATE_INPUT_VALUE", OIDC_CLIENT_ID: "id", OIDC_CLIENT_SECRET: "secret" },
    ];
    for (const settings of cases) {
      const result = importEnv(settings);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /OIDC_/);
      assert.doesNotMatch(result.stderr, /PRIVATE_INPUT_VALUE/);
    }
  });
  it("keeps signing/encryption secret bytes unchanged and numeric defaults stable", () => {
    const secret = "  test-secret-0123456789abcdef0123456789  ";
    const result = decoded(importEnv({ AUTH_SECRET: secret, BETTER_AUTH_SECRET: secret }));
    assert.equal(result.env[project === "homehub" ? "AUTH_SECRET" : "BETTER_AUTH_SECRET"], secret);
    const defaults =
      project === "finapp"
        ? { PORT: 6253, PUSH_SEND_TIMEOUT: 10000 }
        : project === "fitapp"
          ? { PORT: 6254, PUSH_SEND_TIMEOUT: 10000 }
          : project === "familee"
            ? { DATABASE_POOL_MAX: 10, MEDIA_MAX_UPLOAD_MB: 25 }
            : {};
    for (const [name, value] of Object.entries(defaults)) {
      assert.equal(result.env[name], value);
      assert.equal(decoded(importEnv({ [name]: " " })).env[name], value);
      const invalid = importEnv({ [name]: "PRIVATE_INPUT_VALUE" });
      assert.notEqual(invalid.status, 0);
      assert.match(invalid.stderr, new RegExp(name));
      assert.doesNotMatch(invalid.stderr, /PRIVATE_INPUT_VALUE/);
    }
  });
});

describe("standalone startup port gate", () => {
  it("rejects an invalid PORT before creating secrets, migrations or a listener", () => {
    const directory = mkdtempSync(path.join(os.tmpdir(), "suite-invalid-port-"));
    const data = path.join(directory, "must-not-exist");
    try {
      const result = child('await import("./scripts/entrypoint.mjs");', {
        PORT: "PRIVATE_INPUT_VALUE",
        DATA_DIR: data,
        DATABASE_URL: `file:${path.join(data, "test.db")}`,
        MEDIA_ROOT: path.join(data, "media"),
      });
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /PORT must be an integer/);
      assert.doesNotMatch(result.stderr, /PRIVATE_INPUT_VALUE/);
      assert.equal(existsSync(data), false);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
  it("normalizes the missing/default and a whitespace-padded valid PORT before spawn", () => {
    const directory = mkdtempSync(path.join(os.tmpdir(), "suite-valid-port-"));
    const loader = path.join(directory, "loader.mjs");
    const stub =
      "export function spawnSync(){return {status:0}};export function spawn(){console.log(JSON.stringify({port:process.env.PORT}));return {on(){},kill(){}}}";
    writeFileSync(
      loader,
      'import {registerHooks} from "node:module";registerHooks({resolve(s,c,next){return s==="node:child_process"?{url:"data:text/javascript,' +
        encodeURIComponent(stub) +
        '",shortCircuit:true}:next(s,c)}});',
    );
    try {
      for (const [setting, expected] of [
        ["", project === "finapp" ? "6253" : project === "fitapp" ? "6254" : "3000"],
        [" 4321 ", "4321"],
      ] as [string, string][]) {
        const result = child(
          'await import("./scripts/entrypoint.mjs");',
          {
            PORT: setting,
            DATA_DIR: directory,
            DATABASE_URL: `file:${path.join(directory, "test.db")}`,
            MEDIA_ROOT: path.join(directory, "media"),
          },
          ["--import", loader],
        );
        assert.equal(decoded(result).port, expected);
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe("real Next configuration", () => {
  it("uses the suite baseline without dropping CSP, media or cache exceptions", () => {
    const config = decoded(
      child(
        'const m=await import("./next.config.ts");console.log(JSON.stringify({powered:m.default.poweredByHeader,rules:await m.default.headers()}));',
      ),
    );
    assert.equal(config.powered, false);
    const baseline = config.rules.find((rule: { source: string }) => rule.source === "/(.*)")
      .headers as { key: string; value: string }[];
    for (const header of suiteSecurityHeaders())
      assert.equal(baseline.filter((item) => item.key === header.key).length, 1);
    for (const header of suiteSecurityHeaders())
      assert.equal(baseline.find((item) => item.key === header.key)?.value, header.value);
    const csp = baseline.find((item) => item.key === "Content-Security-Policy")?.value;
    if (project === "familee") {
      assert.equal(csp, "frame-ancestors 'none'");
      assert.ok(baseline.some((item) => item.key === "Strict-Transport-Security"));
      const media = config.rules.find(
        (rule: { source: string }) => rule.source === "/api/trees/:slug/media/:path*",
      );
      assert.ok(
        media.headers.some(
          (item: { key: string; value: string }) =>
            item.key === "X-Frame-Options" && item.value === "SAMEORIGIN",
        ),
      );
    } else if (project === "finapp" || project === "fitapp") {
      assert.match(csp ?? "", /default-src 'self'/);
      assert.match(csp ?? "", /frame-ancestors 'none'/);
      assert.ok(
        config.rules.some((rule: { headers: { key: string; value: string }[] }) =>
          rule.headers.some((item) => item.key === "Cache-Control" && item.value === "no-cache"),
        ),
      );
    }
  });
});
