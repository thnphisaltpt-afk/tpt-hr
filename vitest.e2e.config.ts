import { defineConfig } from "vitest/config";
import path from "node:path";

/**
 * End-to-end: the real production build (`next start`) against a throw-away PostgreSQL,
 * driven over HTTP with login cookies — the same path a browser takes. Run: npm run test:e2e
 */
export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    include: ["tests/e2e/**/*.test.ts"],
    globalSetup: ["./tests/e2e/setup.ts"],
    pool: "forks",
    poolOptions: { forks: { singleFork: true } },
    testTimeout: 60_000,
    hookTimeout: 600_000,
  },
});
