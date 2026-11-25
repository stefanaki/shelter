// Screenshot and layout tests of the built shell against a scripted hub (docs/ui.md §12).
// `make check` builds first; `make ui-baseline` rewrites the screenshots.
import { createHash } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";

// Each checkout gets its own port from its path, so worktrees side by side never share a
// server; SHELTER_E2E_PORT overrides it. The workers read this file again and get the same.
const PORT = Number(
  process.env.SHELTER_E2E_PORT ??
    40000 +
      (createHash("sha256")
        .update(import.meta.dirname)
        .digest()
        .readUInt16BE(0) %
        10000),
);
const LIGHT_SPECS = /(shell|cards|settings)\.spec/;

export default defineConfig({
  testDir: "e2e",
  snapshotPathTemplate: `{testDir}/baselines/{testFilePath}/{arg}-{projectName}{ext}`,
  updateSnapshots: "missing",
  fullyParallel: true,
  reporter: [["list"]],
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.002 } },
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    colorScheme: "dark",
    reducedMotion: "reduce",
    locale: "en-GB",
    timezoneId: "Europe/Athens",
    serviceWorkers: "block",
  },
  projects: [
    {
      name: "phone",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 390, height: 844 },
        hasTouch: true,
      },
    },
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
      },
    },
    // Light where the system is light (docs/ui.md U2): the frame, the cards and the forms.
    {
      name: "phone-light",
      testMatch: LIGHT_SPECS,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        colorScheme: "light",
      },
    },
    {
      name: "desktop-light",
      testMatch: LIGHT_SPECS,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        colorScheme: "light",
      },
    },
  ],
  webServer: {
    command: `npx vite preview --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false,
  },
});
