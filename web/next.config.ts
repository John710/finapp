import type { NextConfig } from "next";

/**
 * FinApp web — a static export.
 *
 * The backend (Fastify) serves the API and these files from one container, exactly as it served the
 * Vue build before: `next build` writes `out/`, the Dockerfile copies it to `backend/public`, and a
 * request for a page that has no file of its own falls back to `index.html` (server.js).
 */
const nextConfig: NextConfig = {
  output: "export",
  // A page is a directory with an index.html, so the static handler finds it without a rewrite.
  trailingSlash: true,
  images: { unoptimized: true },
};

export default nextConfig;
