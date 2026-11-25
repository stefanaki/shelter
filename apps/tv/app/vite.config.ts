import legacy from "@vitejs/plugin-legacy";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// webOS 22 runs ~Chromium 87. It supports ES modules, so it gets the modern bundle,
// transpiled for Chromium 87 with the polyfills it lacks; scripts/check-syntax.mjs
// verifies the output after each build.
const TV_BROWSERS = ["chrome >= 87"];

export default defineConfig({
  // The hub serves the build at /tv/.
  base: "/tv/",
  plugins: [
    react(),
    legacy({
      modernTargets: TV_BROWSERS,
      modernPolyfills: true,
      renderLegacyChunks: false,
    }),
  ],
  build: { cssTarget: "chrome87" },
  server: {
    proxy: {
      "/api": { target: "http://127.0.0.1:8080", ws: true },
      "/c": "http://127.0.0.1:8080",
    },
  },
  test: {
    name: "tv",
    root: import.meta.dirname,
    include: ["src/**/*.test.{ts,tsx}"],
    environment: "jsdom",
    setupFiles: ["src/test-setup.ts"],
  },
});
