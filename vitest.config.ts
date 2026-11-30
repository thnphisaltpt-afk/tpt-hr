import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    globalSetup: ["./tests/global-setup.ts"],
    exclude: ["tests/e2e/**", "node_modules/**"], // end-to-end suite has its own config (vitest.e2e.config.ts)
    pool: "forks",
    poolOptions: { forks: { singleFork: true } }, // tests share one database; run files sequentially
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
