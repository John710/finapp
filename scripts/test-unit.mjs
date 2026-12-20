import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/** Shell-independent discovery: nested TypeScript and JavaScript suites run together. */
const root = path.resolve("tests");
const files = fs
  .readdirSync(root, { recursive: true })
  .filter((file) => /\.test\.(ts|mjs)$/.test(file))
  .sort()
  .map((file) => path.join(root, file));
if (files.length === 0) throw new Error("No unit test files found");
const loader = path.join(root, "loader.mjs");
const env = { ...process.env };
delete env.NODE_TEST_CONTEXT;
const result = spawnSync(
  process.execPath,
  [...(fs.existsSync(loader) ? ["--import", loader] : []), "--test", ...files],
  { stdio: "inherit", env },
);
process.exit(result.status ?? 1);
