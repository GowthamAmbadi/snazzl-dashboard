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
  },
};

export default nextConfig;
