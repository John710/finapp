/** Pure browser-origin policy. Authentication and response envelopes belong to the app adapter. */
export function createMutationOriginPolicy(
  origins: readonly (string | undefined)[],
  options: { hostFallback?: boolean; strictConfiguration?: boolean } = {},
) {
  const trusted = new Set<string>();
  for (const value of origins) {
    if (!value?.trim()) continue;
    try {
      trusted.add(new URL(value.trim()).origin);
    } catch (error) {
      if (options.strictConfiguration) throw error;
    }
  }
  return function trustedMutation(request: Request): boolean {
    const origin = request.headers.get("origin");
    if (origin === null) {
      const site = request.headers.get("sec-fetch-site");
      return site !== "same-site" && site !== "cross-site";
    }
    if (trusted.has(origin)) return true;
    if (!options.hostFallback || trusted.size) return false;
    try {
      const url = new URL(origin),
        host = request.headers.get("host");
      return (url.protocol === "http:" || url.protocol === "https:") && !!host && url.host === host;
    } catch {
      return false;
    }
  };
}
