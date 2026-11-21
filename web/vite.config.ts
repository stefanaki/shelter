import legacy from "@vitejs/plugin-legacy";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { defineConfig } from "vitest/config";
import { flavorEntry } from "./scripts/flavor.mjs";

// The TV runs webOS 22 (~Chromium 87). It supports ES modules, so it gets the
// modern bundle, transpiled for Chromium 87 with the polyfills it lacks.
// scripts/check-tv-syntax.mjs verifies the output after each build.
const TV_BROWSERS = ["chrome >= 87"];

export default defineConfig({
  plugins: [
    react(),
    legacy({
      modernTargets: TV_BROWSERS,
      modernPolyfills: true,
      renderLegacyChunks: false,
    }),
  ],
  // The look, chosen at build time (docs/ui.md U2); an unknown name fails the build.
  resolve: { alias: { "@shelter/flavor": flavorEntry(process.env.SHELTER_FLAVOR) } },
  build: {
    cssTarget: "chrome87",
    rollupOptions: {
      input: {
        mobile: resolve(import.meta.dirname, "index.html"),
        tv: resolve(import.meta.dirname, "tv/index.html"),
      },
    },
  },
  server: {
    proxy: {
      "/api": { target: "http://127.0.0.1:8080", ws: true },
    },
  },
  test: {
    name: "web",
    root: import.meta.dirname,
    include: ["src/**/*.test.{ts,tsx}", "scripts/**/*.test.ts"],
    environment: "jsdom",
    setupFiles: ["sdk/src/test-setup.ts"],
  },
});
