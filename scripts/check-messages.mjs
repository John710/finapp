/** Check that the root message catalogues have the same nonempty text keys. */
import { readdirSync, readFileSync } from "node:fs";

const directory = new URL("../messages/", import.meta.url);
const files = readdirSync(directory, { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
  .map((entry) => entry.name)
  .sort();
const problems = [];

function flatten(node, file, prefix, out) {
  if (typeof node === "string" && node.trim() && prefix) {
    out.add(prefix);
    return;
  }
  if (!node || typeof node !== "object" || Array.isArray(node) || !Object.keys(node).length) {
    problems.push(file + ": expected nonempty text or namespace at " + (prefix || "<root>"));
    return;
  }
  for (const [key, value] of Object.entries(node)) {
    if (!key || key.includes(".")) {
      problems.push(file + ": invalid key under " + (prefix || "<root>") + ": " + key);
      continue;
    }
    flatten(value, file, prefix ? prefix + "." + key : key, out);
  }
}

for (const required of ["ru.json", "en.json"]) {
  if (!files.includes(required)) problems.push("Missing required catalogue: " + required);
}
const catalogues = files.map((file) => {
  const keys = new Set();
  flatten(JSON.parse(readFileSync(new URL(file, directory), "utf8")), file, "", keys);
  return { file, keys };
});
const allKeys = new Set(catalogues.flatMap(({ keys }) => [...keys]));

for (const key of [...allKeys].sort()) {
  for (const { file, keys } of catalogues) {
    if (!keys.has(key)) problems.push(file + ": missing key " + key);
  }
}

if (problems.length) {
  console.error(problems.join("\n"));
  process.exitCode = 1;
} else {
  console.log("messages: " + files.join(", ") + " - " + allKeys.size + " keys, no gaps");
}
