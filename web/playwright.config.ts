// Screenshot and layout tests of the built shell against a scripted hub (docs/ui.md §12).
// `make ui-e2e` builds first; `make ui-baseline` rewrites the screenshots.
import { defineConfig, devices } from "@playwright/test";
import { flavorName } from "./scripts/flavor.mjs";

// A worktree running beside another sets its own port, so neither reuses the other's server.
const PORT = Number(process.env.SHELTER_E2E_PORT ?? 4173);
// Each flavour keeps its own baselines; the build under test must be of the same flavour.
const FLAVOR = flavorName(process.env.SHELTER_FLAVOR);

export default defineConfig({
  testDir: "e2e",
  snapshotPathTemplate: `{testDir}/baselines/${FLAVOR}/{testFilePath}/{arg}-{projectName}{ext}`,
  updateSnapshots: "missing",
  fullyParallel: true,
  reporter: [["list"]],
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.002 } },
  use: { baseURL: `http://127.0.0.1:${PORT}`, colorScheme: "dark", reducedMotion: "reduce", locale: "en-GB", timezoneId: "Europe/Athens" },
  projects: [
    {
      name: "phone",
      testIgnore: /tv\.spec/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 }, hasTouch: true },
    },
    { name: "desktop", testIgnore: /tv\.spec/, use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "tv", testMatch: /tv\.spec/, use: { ...devices["Desktop Chrome"], viewport: { width: 1920, height: 1080 } } },
  ],
  webServer: {
    command: `npx vite preview --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: !process.env.CI,
  },
});
