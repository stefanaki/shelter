// One Vitest run for the shell, the SDK, every plugin UI and the TV app (`npm test` at the root).
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const setup = "web/sdk/src/test-setup.ts";

export default defineConfig({
  test: {
    projects: [
      "web/vite.config.ts",
      "webos/app/vite.config.ts",
      {
        plugins: [react()],
        test: {
          name: "sdk",
          root: "web/sdk",
          environment: "jsdom",
          setupFiles: ["src/test-setup.ts"],
        },
      },
      {
        plugins: [react()],
        test: {
          name: "plugins",
          include: ["{plugins/*,hub/src/shelter/*}/ui/src/**/*.test.{ts,tsx}"],
          environment: "jsdom",
          setupFiles: [setup],
        },
      },
      {
        test: {
          name: "webos",
          include: ["webos/launcher/*.test.js"],
          environment: "jsdom",
        },
      },
    ],
  },
});
