import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Separate output folder for end-to-end test builds (tests/e2e), so they never mix with real builds.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  turbopack: {
    root: process.cwd(),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  experimental: {
    serverActions: { bodySizeLimit: "2mb" },
    // Keep visited pages in the browser for 30 s so switching back to a tab is instant.
    // Any save (server action) refreshes them straight away.
    staleTimes: { dynamic: 30 },
  },
};

export default nextConfig;
