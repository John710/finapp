/** One cache and one in-flight request per release-client instance. Failures are cached briefly. */
import { versionFromRelease } from "@/lib/release-version";

const SUCCESS_TTL_MS = 6 * 60 * 60 * 1000;
const FAILURE_TTL_MS = 10 * 60 * 1000;
const TIMEOUT_MS = 4_000;

export function createReleaseClient(options: {
  repository: string;
  userAgent: string;
  fetch?: typeof globalThis.fetch;
  now?: () => number;
}) {
  const clock = options.now ?? Date.now;
  let cached: { at: number; latest: string | null } | undefined;
  let pending: Promise<string | null> | undefined;
  return async function latestRelease(): Promise<string | null> {
    if (pending) return pending;
    if (cached) {
      const age = clock() - cached.at;
      const ttl = cached.latest ? SUCCESS_TTL_MS : FAILURE_TTL_MS;
      if (age >= 0 && age < ttl) return cached.latest;
    }
    pending = (async () => {
      let latest: string | null = null;
      try {
        const response = await (options.fetch ?? globalThis.fetch)(
          `https://api.github.com/repos/${options.repository}/releases/latest`,
          {
            headers: { accept: "application/vnd.github+json", "user-agent": options.userAgent },
            signal: AbortSignal.timeout(TIMEOUT_MS),
            cache: "no-store",
          },
        );
        if (response.ok) latest = versionFromRelease(await response.json());
      } catch {
        // Offline instances have no update to announce.
      }
      cached = { at: clock(), latest };
      return latest;
    })();
    try {
      return await pending;
    } finally {
      pending = undefined;
    }
  };
}
