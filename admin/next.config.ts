import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // Dev: proxy admin API calls through the Next dev server so the browser stays
  // same-origin (no CORS, the HttpOnly `pengu_admin_session` cookie works).
  // In production Caddy routes /admin/v1/* to the api service directly, so this
  // rewrite never fires there. Mirror of apps/web's /api rewrite.
  async rewrites() {
    return [
      {
        source: "/admin/v1/:path*",
        destination: `${process.env.API_INTERNAL_URL ?? "http://localhost:8080"}/admin/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;

