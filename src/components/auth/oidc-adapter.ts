"use client";
/** FinApp public provider discovery and its existing OIDC start endpoint. */
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
export function useOidcProvider() {
  const [provider, setProvider] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const config = await api<{ oidcEnabled?: boolean; oidcProviderName?: string | null }>(
          "/config/public",
          { signal: controller.signal },
        );
        if (!controller.signal.aborted && config.oidcEnabled)
          setProvider(config.oidcProviderName ?? "OIDC");
      } catch {
        /* Optional provider configuration. */
      }
    })();
    return () => controller.abort();
  }, []);
  return provider;
}
export function startOidc(invite?: string) {
  window.location.assign(
    `/api/v1/auth/oidc/start${invite ? `?invite=${encodeURIComponent(invite)}` : ""}`,
  );
}
