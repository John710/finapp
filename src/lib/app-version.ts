/**
 * FinApp web — where the project lives and which release it is on.
 *
 * The two links of the profile menu ("star on GitHub", "have an issue?") and the footer's update
 * notice come from here, so a fork changes one line. The release helpers are pure and mirrored in
 * the other apps of the household: a tag nobody can read is never an update.
 */

import pkg from "../../package.json" with { type: "json" };

export const REPOSITORY = "John710/finapp";

export const REPOSITORY_URL = `https://github.com/${REPOSITORY}`;

export const ISSUES_URL = `${REPOSITORY_URL}/issues`;

/** The page of the newest release, which GitHub keeps at this address. */
export const LATEST_RELEASE_URL = `${REPOSITORY_URL}/releases/latest`;

/** The version of this build (read from package.json), shown in the footer. */
export const APP_VERSION: string = pkg.version;

/**
 * The numbers of a version: "1.5.1" and "v1.5.1" both read as [1, 5, 1]. A tag that is not a plain
 * version — "nightly", "1.6.0-rc.1" — is null, and the caller decides what that means.
 */
export function parseVersion(text: string | null | undefined): number[] | null {
  if (typeof text !== "string") return null;

  const tag = text.trim().replace(/^v/i, "");
  if (!/^\d+(\.\d+)*$/.test(tag)) return null;

  return tag.split(".").map(Number);
}

/**
 * Which of two versions is the later one: a negative number, zero or a positive one, as a
 * comparison answers — or null when either side is not a version at all. The parts are compared as
 * numbers, so 0.10.0 is newer than 0.9.9, and a version that stops early counts as zero-padded
 * ("0.6" is the same as "0.6.0").
 */
export function compareVersions(left: string, right: string): number | null {
  const mine = parseVersion(left);
  const theirs = parseVersion(right);
  if (!mine || !theirs) return null;

  const length = Math.max(mine.length, theirs.length);
  for (let part = 0; part < length; part += 1) {
    const a = mine[part] ?? 0;
    const b = theirs[part] ?? 0;
    if (a !== b) return a < b ? -1 : 1;
  }

  return 0;
}

/**
 * Whether a release is newer than this build. A tag nobody can read is never an update: the footer
 * would rather say nothing than send the reader after a release that does not exist.
 */
export function isNewer(candidate: string, current: string = APP_VERSION): boolean {
  const order = compareVersions(candidate, current);
  return order !== null && order > 0;
}
