/** Copy the actual runtime dependency closure of drivers used outside Next's standalone trace. */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const root = path.resolve("node_modules");
const output = path.resolve(process.argv[2] || "/drivers");
const visited = new Set();
function copyPackage(name, requireFrom, optional = false) {
  let directory;
  try {
    directory = path.dirname(requireFrom.resolve(name));
    while (
      !fs.existsSync(path.join(directory, "package.json")) ||
      JSON.parse(fs.readFileSync(path.join(directory, "package.json"), "utf8")).name !== name
    ) {
      const parent = path.dirname(directory);
      if (parent === directory) throw new Error(`Could not locate package ${name}`);
      directory = parent;
    }
  } catch (error) {
    if (optional) return;
    throw error;
  }
  if (visited.has(directory)) return;
  visited.add(directory);
  const relative = path.relative(root, directory);
  if (relative.startsWith("..") || path.isAbsolute(relative))
    throw new Error("Driver escaped node_modules");
  const destination = path.join(output, relative);
  if (name === "better-sqlite3") {
    // Resolve the binary actually loaded on this native runner (including libc),
    // rather than shipping SQLite sources and every foreign prebuild.
    const before = new Set(Object.keys(requireFrom.cache));
    const Database = requireFrom(name);
    const probe = new Database(":memory:");
    probe.close();
    const binary =
      Object.keys(requireFrom.cache).find(
        (file) =>
          file.startsWith(`${directory}${path.sep}`) && file.endsWith(".node") && !before.has(file),
      ) ??
      Object.keys(requireFrom.cache).find(
        (file) => file.startsWith(`${directory}${path.sep}`) && file.endsWith(".node"),
      );
    if (!binary) throw new Error("Could not locate the active SQLite native binding");
    fs.mkdirSync(destination, { recursive: true });
    for (const entry of ["lib", "package.json", "LICENSE"]) {
      fs.cpSync(path.join(directory, entry), path.join(destination, entry), { recursive: true });
    }
    const target = path.join(destination, path.relative(directory, binary));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(binary, target);
  } else {
    fs.cpSync(directory, destination, { recursive: true });
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(directory, "package.json"), "utf8"));
  const requireChild = createRequire(path.join(directory, "package.json"));
  for (const dependency of Object.keys(manifest.dependencies || {}))
    copyPackage(dependency, requireChild);
  for (const dependency of Object.keys(manifest.optionalDependencies || {}))
    copyPackage(dependency, requireChild, true);
}
fs.mkdirSync(output, { recursive: true });
const requireRoot = createRequire(path.resolve("package.json"));
for (const name of process.argv.slice(3).length
  ? process.argv.slice(3)
  : ["pg", "mysql2", "better-sqlite3", "drizzle-orm"])
  copyPackage(name, requireRoot);
