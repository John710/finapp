/** Checks copied suite sources without fetching repositories or executing application code. */
import { createHash } from "node:crypto";
import { readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projects = ["homehub", "familee", "finapp", "fitapp", "homebro"];
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifestPath = "scripts/suite-files.json";
const normalize = (text) => text.replace(/\r\n/g, "\n");
const digest = (text) => createHash("sha256").update(text).digest("hex");

function confinedFile(directory, relative) {
  if (typeof relative !== "string" || path.isAbsolute(relative) || relative.includes("\\")) {
    throw new Error("Suite paths must be relative POSIX paths");
  }
  const resolvedRoot = realpathSync(directory);
  const resolved = realpathSync(path.resolve(resolvedRoot, relative));
  const inside = path.relative(resolvedRoot, resolved);
  if (!inside || inside.startsWith(`..${path.sep}`) || inside === ".." || path.isAbsolute(inside)) {
    throw new Error(`Suite path escapes its repository: ${relative}`);
  }
  return resolved;
}

function readCopy(directory, selection) {
  const relative = typeof selection === "string" ? selection : selection.path;
  const source = normalize(readFileSync(confinedFile(directory, relative), "utf8"));
  if (typeof selection === "string") return source;
  if ("jsonPath" in selection) {
    if (!Array.isArray(selection.jsonPath) || selection.jsonPath.length === 0) {
      throw new Error(`Invalid JSON path in ${relative}`);
    }
    let node = JSON.parse(source);
    for (const key of selection.jsonPath) {
      if (
        typeof key !== "string" ||
        node === null ||
        typeof node !== "object" ||
        !Object.hasOwn(node, key)
      ) {
        throw new Error(`Missing JSON field in ${relative}: ${selection.jsonPath.join(".")}`);
      }
      node = node[key];
    }
    function ordered(value) {
      if (Array.isArray(value)) return value.map(ordered);
      if (value !== null && typeof value === "object") {
        return Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, ordered(value[key])]),
        );
      }
      return value;
    }
    return JSON.stringify(ordered(node));
  }
  const { start, end } = selection;
  if (typeof start !== "string" || !start || typeof end !== "string" || !end) {
    throw new Error(`Invalid region in ${relative}`);
  }
  const from = source.indexOf(start);
  const until = source.indexOf(end, from + start.length);
  if (
    from < 0 ||
    until < 0 ||
    source.indexOf(start, from + start.length) !== -1 ||
    source.indexOf(end, until + end.length) !== -1
  ) {
    throw new Error(`Region markers must occur exactly once in ${relative}`);
  }
  return `${source.slice(from, until).replace(/\n+$/, "")}\n`;
}

function run() {
  const peers = new Map();
  let refresh = false;
  const args = process.argv.slice(2);
  while (args.length) {
    const option = args.shift();
    if (option === "--refresh") {
      refresh = true;
    } else if (option === "--peer") {
      const value = args.shift() ?? "";
      const equals = value.indexOf("=");
      const name = value.slice(0, equals);
      const directory = value.slice(equals + 1);
      if (equals < 1 || !projects.includes(name) || !directory || peers.has(name)) {
        throw new Error("Expected one --peer project=directory for each selected peer");
      }
      peers.set(name, path.resolve(directory));
    } else {
      throw new Error(`Unknown option: ${option}`);
    }
  }

  const project = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).name;
  if (!projects.includes(project)) throw new Error("Unknown suite package name");
  if (peers.has(project) && realpathSync(peers.get(project)) !== realpathSync(root)) {
    throw new Error("The current project cannot be replaced with another checkout");
  }
  peers.set(project, root);
  if (refresh && projects.some((name) => !peers.has(name))) {
    throw new Error("Refreshing requires explicit paths to all five suite checkouts");
  }

  const manifestText = normalize(readFileSync(path.join(root, manifestPath), "utf8"));
  const manifest = JSON.parse(manifestText);
  if (manifest.version !== 1 || !Array.isArray(manifest.files) || manifest.files.length === 0) {
    throw new Error("Invalid or empty suite manifest");
  }
  const ids = new Set();
  const failures = [];
  let checked = 0;
  for (const entry of manifest.files) {
    if (
      typeof entry.id !== "string" ||
      !entry.id ||
      ids.has(entry.id) ||
      !/^[a-f0-9]{64}$/.test(entry.sha256) ||
      !entry.copies ||
      typeof entry.copies !== "object" ||
      Object.keys(entry.copies).length < 2 ||
      Object.keys(entry.copies).some((name) => !projects.includes(name))
    ) {
      throw new Error(`Invalid or duplicate suite entry: ${entry.id}`);
    }
    ids.add(entry.id);
    let firstHash;
    for (const [name, selection] of Object.entries(entry.copies)) {
      if (!peers.has(name)) continue;
      const hash = digest(readCopy(peers.get(name), selection));
      checked++;
      if (refresh) {
        if (firstHash && hash !== firstHash) failures.push(`${entry.id}: copies differ (${name})`);
        firstHash ??= hash;
      } else if (hash !== entry.sha256) {
        failures.push(`${entry.id}: ${name} differs from the suite manifest`);
      }
    }
    if (refresh) entry.sha256 = firstHash;
  }
  if (!checked) throw new Error("No sources selected for this project");

  if (!refresh) {
    for (const [name, directory] of peers) {
      if (normalize(readFileSync(confinedFile(directory, manifestPath), "utf8")) !== manifestText) {
        failures.push(`${name}: suite manifests differ`);
      }
    }
  }
  if (failures.length) throw new Error(failures.join("\n"));

  if (refresh) {
    const output = `${JSON.stringify(manifest, null, 2)}\n`;
    // Validate every destination before the first write. Only tracked manifests are replaced.
    const destinations = [...peers.values()].map((directory) =>
      confinedFile(directory, manifestPath),
    );
    for (const destination of destinations) {
      const temporary = `${destination}.${process.pid}.tmp`;
      writeFileSync(temporary, output, { flag: "wx" });
      renameSync(temporary, destination);
    }
  }
  console.log(
    `Suite sources: ${checked} copies, ${manifest.files.length} groups${refresh ? " refreshed" : " checked"}`,
  );
}

try {
  run();
} catch (error) {
  console.error(error instanceof Error ? error.message : "Suite source check failed");
  process.exitCode = 1;
}
