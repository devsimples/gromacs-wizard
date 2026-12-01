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
  },
});
