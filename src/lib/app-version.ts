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

/**
 * The version of this build, shown in the footer. Normally package.json's; CI passes the git
 * tag number (beta suffix included) as a build argument, so a beta image's footer says
 * "1.6.0-beta.2" instead of pretending to be the release.
 */
export const APP_VERSION: string = process.env.NEXT_PUBLIC_APP_VERSION || pkg.version;

import { compareVersions } from "@/lib/release-version";

export function isNewer(candidate: string, current: string = APP_VERSION): boolean {
  const order = compareVersions(candidate, current);
  return order !== null && order > 0;
}
