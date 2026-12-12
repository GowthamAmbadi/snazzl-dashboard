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
  // Security headers (Next.js PWA guide). The service worker is never cached, so updates reach
  // every phone, and may only run scripts from this site.
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ];
  },
  experimental: {
    serverActions: { bodySizeLimit: "4mb" },  // announcement attachments (3 MB) and receipts; Vercel allows 4.5 MB
    // Keep visited pages in the browser for 30 s so switching back to a tab is instant.
    // Any save (server action) refreshes them straight away.
    staleTimes: { dynamic: 30 },
  },
};

export default nextConfig;
