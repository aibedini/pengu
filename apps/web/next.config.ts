import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // Dev: proxy API calls through the web server so the browser stays same-origin
  // (no CORS, cookies work). In production Caddy routes /api/* to the api service
  // directly, so this rewrite never fires there.
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${process.env.API_INTERNAL_URL ?? "http://localhost:8080"}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
