#!/usr/bin/env node
/**
 * Suite — the notes of a GitHub release, written from the commits since the previous tag.
 *
 * The commit subjects follow Conventional Commits ("feat: ...", "fix(builder): ..."). The prefix
 * decides the group; a subject without a known prefix goes to "Other", so nothing is lost. Every
 * item links to its commit and credits its author first (`@login`), then the commit link, and the notes end with a link
 * that compares the two tags.
 *
 *   node scripts/release-notes.mjs <previous-tag> <tag> > notes.md
 *   gh release create <tag> --title "HomeHub <version>" --notes-file notes.md
 *
 * Only the headings that have items are printed, in the order below.
 */

import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const GROUPS = [
  { title: "Features", types: ["feat"] },
  { title: "Improvements", types: ["perf", "refactor"] },
  { title: "Bug fixes", types: ["fix"] },
  { title: "Tests", types: ["test"] },
  { title: "Documentation", types: ["docs"] },
  { title: "Build and release", types: ["ci", "build", "chore"] },
  { title: "Other", types: [] },
];

const SUBJECT = /^([a-z]+)(\([^)]*\))?!?:\s*(.+)$/;

function git(args) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

/** "owner/repo" from the origin remote, for the commit and compare links. */
function repository() {
  const url = git(["remote", "get-url", "origin"]);
  const match = /github\.com[:/](.+?)(?:\.git)?$/.exec(url);
  if (!match) throw new Error(`origin is not a GitHub remote: ${url}`);
  return match[1];
}

export function commitsBetween(previous, tag, command = git) {
  const out = command([
    "log",
    previous ? `${previous}..${tag}` : tag,
    "--no-merges",
    "--format=%H%x09%s%x09%an%x09%ae",
  ]);
  if (out === "") return [];
  return out.split("\n").map((line) => {
    const [hash, subject, author, email] = line.split("\t");
    return { hash, subject, author, email };
  });
}

/**
 * The author's GitHub login: from a noreply address (`123+login@users.noreply.github.com`), else
 * the repository owner when the author name is the owner's, else the author name compacted.
 */
function loginOf(commit, repo) {
  const noreply = /^\d+\+(.+)@users\.noreply\.github\.com$/.exec(commit.email ?? "");
  if (noreply) return noreply[1];
  const owner = repo.split("/")[0];
  if ((commit.author ?? "").toLowerCase().includes(owner.toLowerCase())) return owner;
  return (commit.author ?? "").replace(/\s+/g, "");
}

function groupOf(type) {
  return GROUPS.find((group) => group.types.includes(type)) ?? GROUPS[GROUPS.length - 1];
}

export function renderNotes(repo, commits, previous, tag) {
  const buckets = new Map(GROUPS.map((group) => [group.title, []]));

  for (const commit of commits) {
    const match = SUBJECT.exec(commit.subject);
    const type = match ? match[1] : "";
    const text = match ? match[3] : commit.subject;
    const group = match ? groupOf(type) : GROUPS[GROUPS.length - 1];
    const short = commit.hash.slice(0, 7);
    const login = loginOf(commit, repo);
    buckets
      .get(group.title)
      .push(
        `- ${text} ([@${login}](https://github.com/${login}) - [\`${short}\`](https://github.com/${repo}/commit/${commit.hash}))`,
      );
  }

  const lines = [];
  for (const [title, items] of buckets) {
    if (items.length === 0) continue;
    lines.push(`### ${title}`, "", ...items, "");
  }
  lines.push(
    previous
      ? `**Full Changelog**: https://github.com/${repo}/compare/${previous}...${tag}`
      : `**Full Changelog**: https://github.com/${repo}/commits/${tag}`,
    "",
  );
  return lines.join("\n");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [previous, tag] = process.argv.slice(2);
  if (previous === undefined || !tag) {
    console.error("usage: node scripts/release-notes.mjs <previous-tag-or-empty> <tag>");
    process.exit(2);
  }
  process.stdout.write(renderNotes(repository(), commitsBetween(previous, tag), previous, tag));
}
