/**
 * FinApp - the newest release on GitHub, for the footer's update notice.
 *
 * The interface is a static export, so it cannot ask GitHub itself without loosening the content
 * policy; the backend asks instead and keeps the answer. The version of the build is already in the
 * bundle, so this route only reports what GitHub knows and the footer decides whether it is news.
 * A failed check - an instance on a home network often has no way out - is retried sooner than a
 * good one, and never turns into an error: an instance without internet simply has nothing to say.
 */

import type { FastifyInstance } from "fastify";
import { env } from "../services/env.ts";

const REPOSITORY = env.GITHUB_REPOSITORY;

/** How long a good answer is kept, and how long a failed one. */
const GOOD_ANSWER_MS = 6 * 60 * 60 * 1000;
const FAILED_ANSWER_MS = 10 * 60 * 1000;

/** GitHub answers in a moment; a page of the app must not wait on it. */
const TIMEOUT_MS = 4000;

/** The newest release seen so far, and when it was seen. */
let lastCheck: { at: number; latest: string | null } | null = null;

/** The version a release tag carries ("v1.5.0" -> "1.5.0"), or null when it is not a version. */
function versionFromTag(tag: unknown): string | null {
  if (typeof tag !== "string") return null;
  const version = tag.trim().replace(/^v/i, "");
  return /^\d+(\.\d+)*$/.test(version) ? version : null;
}

/** The version of the newest release, or null when GitHub could not be reached. */
async function fetchLatestVersion(): Promise<string | null> {
  try {
    const answer = await fetch(`https://api.github.com/repos/${REPOSITORY}/releases/latest`, {
      headers: {
        accept: "application/vnd.github+json",
        // GitHub refuses a request that names no client.
        "user-agent": `finapp (${REPOSITORY})`,
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (!answer.ok) return null;

    const payload = (await answer.json()) as { tag_name?: unknown };
    return versionFromTag(payload?.tag_name);
  } catch {
    // No way out, a proxy in the middle, a rate limit: the app goes on without the news.
    return null;
  }
}

async function versionRoutes(fastify: FastifyInstance) {
  fastify.get(
    "/version",
    {
      config: { public: true },
    },
    async () => {
      const now = Date.now();
      const age = lastCheck === null ? Number.POSITIVE_INFINITY : now - lastCheck.at;
      // A failed check is kept for the shorter while, so the instance asks again soon enough.
      const kept = lastCheck?.latest ? GOOD_ANSWER_MS : FAILED_ANSWER_MS;

      if (age > kept) {
        lastCheck = { at: now, latest: await fetchLatestVersion() };
      }

      return { latest: lastCheck?.latest ?? null };
    },
  );
}

export default versionRoutes;
