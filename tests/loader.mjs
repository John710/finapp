/**
 * FinApp — makes `@/...` equal `src/...` for unit tests, and provides the
 * environment the env module is parsed with (the HomeHub harness pattern).
 *
 * The app is compiled by Next.js, which reads the alias from tsconfig.json.
 * A unit test runs under plain Node, which does not do that, so the same
 * prefix is resolved here: the hook is registered when the runner starts
 * (`node --import ./tests/loader.mjs --test tests/`).
 *
 * Every test file runs in its own process, so DATABASE_URL gets a fresh
 * temporary SQLite file per process — DB tests are isolated by construction.
 */

import { statSync } from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// Environment variables for tests: lib/env.ts reads them on import.
process.env.BETTER_AUTH_SECRET ??= "test-secret-0123456789abcdef0123456789";
process.env.ENCRYPTION_KEY ??= "ab".repeat(32);
process.env.DATABASE_URL ??= `file:${path.join(os.tmpdir(), `finapp-test-${process.pid}.db`)}`;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

registerHooks({
  resolve(specifier, context, nextResolve) {
    // Next's extensionless subpath is a bundler convention, not a Node ESM export.
    if (specifier === "next/server") return nextResolve("next/server.js", context);
    if (!specifier.startsWith("@/")) return nextResolve(specifier, context);
    const base = path.join(root, "src", specifier.slice(2));
    for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")]) {
      try {
        if (statSync(candidate).isFile()) {
          return { url: pathToFileURL(candidate).href, shortCircuit: true };
        }
      } catch {
        // not there - try the next candidate
      }
    }
    // A directory specifier resolves to its index.ts, as the bundler does;
    // plain Node ESM refuses directory imports.
    try {
      if (statSync(base).isDirectory()) {
        return { url: pathToFileURL(path.join(base, "index.ts")).href, shortCircuit: true };
      }
    } catch {
      // not a directory either - fall through to the default resolver
    }
    return nextResolve(specifier, context);
  },
});
