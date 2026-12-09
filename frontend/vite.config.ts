import { defineConfig } from "vitest/config";
import path from "path";

// Pure-function tests only (`src/libs/`, no DOM): `environment: "node"` keeps
// jsdom out, and `include` keeps specs next to their modules without colliding
// with `next build` (which only bundles imported routes).
export default defineConfig({
  resolve: {
    // Same `@/*` → `src/*` mapping as `tsconfig.json`.
    alias: [{ find: "@", replacement: path.resolve(__dirname, "src") }],
  },
  test: {
    environment: "node",
    include: ["src/**/*.spec.ts"],
  },
});
