/** Shared suite unit preload: application aliases and disposable worker environment. */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { installTestEnvironment } from "./test-environment.mjs";
import "./resolve.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const runner = process.execArgv.includes("--test");
const testFile = process.argv.slice(1).some((arg) => /\.test\.(?:mjs|[cm]?ts|tsx|js)$/.test(arg));
if (process.execArgv.some((arg) => arg === "--test-isolation=none")) {
  throw new Error("Unit tests require process isolation");
}
// Node's parent runner must not publish a DB URL that its workers could inherit.
// Standalone SQL contracts import the resolver with their own explicit disposable DSN.
if (testFile && (!runner || process.env.NODE_TEST_CONTEXT !== undefined))
  installTestEnvironment(root);
