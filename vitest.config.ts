import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        extends: true,
        test: { name: "core", include: ["src/**/*.test.ts"], environment: "node" },
      },
      {
        extends: true,
        test: {
          name: "renderer",
          include: ["src/renderer/**/*.test.tsx"],
          environment: "jsdom",
          setupFiles: ["src/renderer/test/setup.ts"],
        },
      },
    ],
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: [
        "src/**/*.test.{ts,tsx}",
        "src/renderer/test/**",
        "src/core/testing.ts",
        // Type-only modules.
        "src/shared/api.ts",
        "src/renderer/src/env.d.ts",
        // Electron glue (window, IPC wiring, preload bridge, React root): exercised by `npm run ui-smoke`.
        "src/main/**",
        "src/preload/**",
        "src/renderer/src/main.tsx",
        // Runs as a child process in cli.test.ts, which V8 coverage does not follow.
        "src/cli/index.ts",
      ],
      reporter: ["text-summary", "text", "html", "lcov"],
      // A floor, not a goal: raise it when coverage grows, never lower it to make a change pass.
      thresholds: { statements: 87, branches: 75, functions: 90, lines: 89 },
    },
  },
});
