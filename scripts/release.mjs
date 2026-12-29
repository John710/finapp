import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function versionParts(tag) {
  const match = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?$/.exec(tag);
  if (!match) throw new Error("Invalid release version");
  if (
    match[4]
      ?.split(".")
      .some(
        (part) =>
          !/^[0-9A-Za-z-]+$/.test(part) || (/^\d+$/.test(part) && !/^(0|[1-9]\d*)$/.test(part)),
      )
  )
    throw new Error("Invalid release prerelease");
  return [BigInt(match[1]), BigInt(match[2]), BigInt(match[3]), match[4]?.split(".")];
}

export function compareVersions(left, right) {
  const a = versionParts(left),
    b = versionParts(right);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i] ? 1 : -1;
  if (!a[3] || !b[3]) return !a[3] && !b[3] ? 0 : !a[3] ? 1 : -1;
  for (let i = 0; i < Math.max(a[3].length, b[3].length); i++) {
    const x = a[3][i],
      y = b[3][i];
    if (x === y) continue;
    if (x === undefined || y === undefined) return x === undefined ? -1 : 1;
    const xn = /^\d+$/.test(x),
      yn = /^\d+$/.test(y);
    if (xn && yn) return BigInt(x) > BigInt(y) ? 1 : -1;
    if (xn !== yn) return xn ? -1 : 1;
    return x > y ? 1 : -1;
  }
  return 0;
}

/** Published ancestors only: failed/unrelated tags and republishing dates do not truncate notes. */
export function previousRelease(tag, releases, isAncestor) {
  const stable = !versionParts(tag)[3];
  return (
    releases
      .filter((release) => !release.draft && release.tag_name !== tag)
      .map((release) => release.tag_name)
      .filter((candidate) => {
        try {
          return (
            /^v/.test(candidate) &&
            (!stable || !versionParts(candidate)[3]) &&
            compareVersions(candidate, tag) < 0
          );
        } catch {
          return false;
        }
      })
      .sort((a, b) => compareVersions(b, a))
      .find((candidate) => isAncestor(candidate, tag)) ?? ""
  );
}

export function validatePackageTag(tag, version) {
  versionParts(tag);
  if (
    !tag.startsWith("v") ||
    (tag !== `v${version}` && !(!version.includes("-") && tag.startsWith(`v${version}-`)))
  )
    throw new Error("Release tag does not match package.json");
}

function run(command, args) {
  return execFileSync(command, args, { encoding: "utf8" }).trim();
}

async function publish() {
  const tag = process.env.GITHUB_REF_NAME;
  const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
  validatePackageTag(tag, pkg.version);
  const labels = {
    homehub: "HomeHub",
    familee: "Familee",
    finapp: "FinApp",
    fitapp: "FitApp",
    homebro: "HomeBro",
  };
  if (!labels[pkg.name]) throw new Error("Unknown suite application");
  const pages = JSON.parse(
    run("gh", [
      "api",
      `repos/${process.env.GITHUB_REPOSITORY}/releases?per_page=100`,
      "--paginate",
      "--slurp",
    ]),
  );
  const previous = previousRelease(tag, pages.flat(), (candidate, current) => {
    try {
      run("git", ["merge-base", "--is-ancestor", candidate, current]);
      return true;
    } catch {
      return false;
    }
  });
  const notes = run(process.execPath, ["scripts/release-notes.mjs", previous, tag]);
  fs.writeFileSync("notes.md", `${notes}\n`);
  let exists = true;
  try {
    run("gh", ["release", "view", tag]);
  } catch {
    exists = false;
  }
  const args = [
    "release",
    exists ? "edit" : "create",
    tag,
    "--title",
    `${labels[pkg.name]} ${tag.slice(1)}`,
    "--notes-file",
    "notes.md",
  ];
  if (!exists) args.push("--verify-tag");
  if (versionParts(tag)[3]) args.push("--prerelease");
  else if (exists) args.push("--prerelease=false");
  run("gh", args);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await publish();
