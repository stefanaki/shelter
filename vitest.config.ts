// One Vitest run for the shell, the SDK, every interface and plugin UI, the TV app and the
// repo-wide checks in scripts/ (`npm test` at the root). The projects are globs, so each UI
// joins the run when its slice brings it back.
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
            "packages/!(ui)/src/**/*.test.{ts,tsx}",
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
