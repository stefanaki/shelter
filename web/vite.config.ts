import tailwind from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { pwa } from "./scripts/pwa.mjs";

export default defineConfig({
  plugins: [react(), tailwind(), pwa()],
  // The shell exposes React, the SDK and the media parts to plugin UIs at startup, so its
  // main chunk holds them all and cannot be split.
  build: { chunkSizeWarningLimit: 2048 },
  server: {
    proxy: {
      "/api": { target: "http://127.0.0.1:8080", ws: true },
      // A connection's routes (architecture §5.4).
      "/c/": { target: "http://127.0.0.1:8080" },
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
