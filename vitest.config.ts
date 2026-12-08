import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const setup = "packages/ui/src/test-setup.ts";

export default defineConfig({
  test: {
    projects: [
      "apps/{web,tv/app}/vite.config.ts",
      {
        plugins: [react()],
        test: {
          name: "sdk",
          root: "packages/ui",
          environment: "jsdom",
          setupFiles: ["src/test-setup.ts"],
        },
      },
      {
        plugins: [react()],
        test: {
          name: "ui",
          include: [
            "packages/*/ui/src/**/*.test.{ts,tsx}",
            "plugins/*/ui/src/**/*.test.{ts,tsx}",
          ],
          environment: "jsdom",
          setupFiles: [setup],
        },
      },
      {
        test: {
          name: "repo",
          include: ["scripts/*.test.ts"],
          environment: "node",
        },
      },
      {
        test: {
          name: "webos",
          include: ["apps/tv/launcher/*.test.js"],
          environment: "jsdom",
        },
      },
    ],
  },
});
