import { defineConfig } from "vitest/config";

// Run through `npm test` (scripts/test.mjs), which normalises the Windows drive letter.
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
