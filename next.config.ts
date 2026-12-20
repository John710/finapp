import { readdirSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import { suiteSecurityHeaders } from "./src/lib/security-headers.mjs";

/**
 * FinApp — one Next.js application (the suite standard, as in HomeHub and
 * Familee): pages and API route handlers in a single standalone server.
 * This replaces the former split (Fastify backend serving a static export
 * from public/); the API domains move into src/app/api/* in stage N2+.
 */
const nextConfig: NextConfig = {
  env: {
    FINAPP_LOCALES: JSON.stringify(
      readdirSync(path.join(process.cwd(), "messages"))
        .filter((file) => file.endsWith(".json"))
        .map((file) => file.slice(0, -5))
        .filter((code) => /^[a-z]{2}(-[A-Za-z0-9]{2,8})?$/.test(code))
        .sort(),
    ),
  },
  // Standalone output: the runtime image ships only the traced server bundle.
  output: "standalone",
  // better-sqlite3 is a native module and must not be bundled.
  serverExternalPackages: ["better-sqlite3"],
  poweredByHeader: false,
  images: { unoptimized: true },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          ...suiteSecurityHeaders(),
          {
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-inline'",
              "style-src 'self' 'unsafe-inline'",
              "img-src 'self' data: https:",
              "connect-src 'self' https://api.coingecko.com https://cdn.jsdelivr.net https://api.github.com",
              "font-src 'self'",
              "object-src 'none'",
              "base-uri 'self'",
              "form-action 'self'",
              "frame-ancestors 'none'",
            ].join("; "),
          },
        ],
      },
      // Document pages must never be served from a shared cache with an
      // immutable lifetime (Next's default for prerendered pages): a cached
      // shell would pin every visitor to the previous release. API routes
      // and hashed static assets keep their own caching.
      {
        source: "/((?!api/|_next/|favicon.ico).*)",
        headers: [{ key: "Cache-Control", value: "no-cache" }],
      },
    ];
  },
};

export default createNextIntlPlugin("./src/i18n/request.ts")(nextConfig);
