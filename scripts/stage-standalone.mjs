import { cpSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";

const source = path.resolve(".next/standalone");
const runtime = "/standalone-runtime";

// Keep only Next's executable output. The Dockerfile adds the runtime
// assets, translations and database migration files explicitly.
for (const name of [".next", "node_modules", "package.json", "server.js"]) {
  cpSync(path.join(source, name), path.join(runtime, name), {
    recursive: true,
    verbatimSymlinks: true,
  });
}
const dependencies = path.join(runtime, "node_modules");
cpSync("/drivers", dependencies, { recursive: true, verbatimSymlinks: true });

function pruneDevelopmentFiles(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) pruneDevelopmentFiles(target);
    if (entry.isFile() && /(?:\.map|\.d\.[cm]?ts)$/.test(entry.name)) rmSync(target);
  }
}
pruneDevelopmentFiles(dependencies);
