import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  compareVersions,
  previousRelease,
  validatePackageTag,
  versionParts,
} from "../scripts/release.mjs";
import { commitsBetween, renderNotes } from "../scripts/release-notes.mjs";

describe("shared release contracts", () => {
  it("orders semantic stable and prerelease versions", () => {
    for (const [a, b] of [
      ["v1.0.0-beta.9", "v1.0.0-beta.10"],
      ["v1.0.0-beta.10", "v1.0.0"],
      ["v1.0.0", "v1.1.0"],
      ["v1.0.0-1", "v1.0.0-alpha"],
    ])
      assert.equal(compareVersions(a, b), -1);
    for (const tag of ["bad", "v01.0.0", "v1.0.0-beta..1", "v1.0.0-01"])
      assert.throws(() => versionParts(tag));
    assert.equal(compareVersions("v1.0.0", "v1.0.0"), 0);
  });
  it("keeps stable/latest publication separate from package-compatible beta tags", () => {
    validatePackageTag("v1.0.0", "1.0.0");
    validatePackageTag("v1.0.0-beta.2", "1.0.0");
    validatePackageTag("v1.0.0-beta.2", "1.0.0-beta.2");
    assert.throws(() => validatePackageTag("v2.0.0", "1.0.0"));
    assert.throws(() => validatePackageTag("main", "1.0.0"));
  });
  it("uses published ancestors and ignores failed, newer, unrelated and draft releases", () => {
    const releases = [
      { tag_name: "v0.9.0" },
      { tag_name: "v1.0.0-beta.1" },
      { tag_name: "v1.0.0-beta.2", draft: true },
      { tag_name: "v9.0.0" },
      { tag_name: "v0.9.9" },
    ];
    const ancestor = (tag) => tag !== "v0.9.9";
    assert.equal(previousRelease("v1.0.0-beta.3", releases, ancestor), "v1.0.0-beta.1");
    assert.equal(previousRelease("v1.0.0", releases, ancestor), "v0.9.0");
    assert.equal(previousRelease("v0.1.0", releases, ancestor), "");
  });
  it("includes the root commit for an initial release and credits every grouped entry", () => {
    const first = {
      hash: "a".repeat(40),
      subject: "feat: first commit",
      author: "Example",
      email: "1+example@users.noreply.github.com",
    };
    let args;
    const commits = commitsBetween("", "v1.0.0", (value) => {
      args = value;
      return `${first.hash}\t${first.subject}\t${first.author}\t${first.email}`;
    });
    assert.equal(args[1], "v1.0.0");
    assert.equal(commits.length, 1);
    const notes = renderNotes("example/project", commits, "", "v1.0.0");
    assert.match(notes, /### Features/);
    assert.match(notes, /first commit/);
    assert.match(notes, /@example/);
    assert.match(notes, /\/commit\/aaaaaaaa/);
    assert.match(notes, /\/commits\/v1.0.0/);
  });
});
