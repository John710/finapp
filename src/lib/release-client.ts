/** One cache and one in-flight request per release-client instance. Failures are cached briefly. */
import { versionFromRelease } from "@/lib/release-version";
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
    const age = cached ? clock() - cached.at : Infinity;
    if (cached && age >= 0 && age < (cached.latest ? 21_600_000 : 600_000)) return cached.latest;
    pending = (async () => {
      let latest: string | null = null;
      try {
        const response = await (options.fetch ?? globalThis.fetch)(`https://api.github.com/repos/${options.repository}/releases/latest`, {
          headers: { accept: "application/vnd.github+json", "user-agent": options.userAgent },
          signal: AbortSignal.timeout(4_000), cache: "no-store",
        });
        if (response.ok) latest = versionFromRelease(await response.json());
      } catch { /* Offline instances have no update to announce. */ }
      cached = { at: clock(), latest };
      return latest;
    })();
    try { return await pending; } finally { pending = undefined; }
  };
}
