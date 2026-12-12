// @vitest-environment node
// Cross-layer contracts that TypeScript and Python cannot check against each other alone.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..");

it("SDK_MAJOR matches between the Python hub and the TypeScript UI SDK", () => {
  const ts = readFileSync(
    join(ROOT, "packages/ui/shared-modules.ts"),
    "utf8",
  ).match(/export const SDK_MAJOR\s*=\s*(\d+)/);
  const py = readFileSync(
    join(ROOT, "apps/hub/src/shelter/uis.py"),
    "utf8",
  ).match(/^SDK_MAJOR\s*=\s*(\d+)/m);
  expect(ts?.[1]).toBeTruthy();
  expect(py?.[1]).toBe(ts?.[1]);
});

it("every plugin page icon is mapped in PageIcon.tsx", () => {
  const pageIcon = readFileSync(
    join(ROOT, "apps/web/src/host/PageIcon.tsx"),
    "utf8",
  );
  const mapped = new Set(
    [...pageIcon.matchAll(/\["([a-z0-9-]+)",\s*[A-Za-z0-9]+Icon\]/g)].map(
      (m) => m[1]!,
    ),
  );
  const pluginsDir = join(ROOT, "plugins");
  const missing: string[] = [];
  for (const name of readdirSync(pluginsDir)) {
    const vite = join(pluginsDir, name, "ui/vite.config.ts");
    if (!existsSync(vite)) continue;
    const text = readFileSync(vite, "utf8");
    for (const match of text.matchAll(/\bicon\s*:\s*["']([a-z0-9-]+)["']/g)) {
      const icon = match[1]!;
      if (!mapped.has(icon)) missing.push(`${name}: ${icon}`);
    }
  }
  expect(missing).toEqual([]);
});

it("every interface package's UI is a shared module the shell exposes and loads", () => {
  const shared = readFileSync(
    join(ROOT, "packages/ui/shared-modules.ts"),
    "utf8",
  );
  const exposed = readFileSync(
    join(ROOT, "apps/web/src/host/expose.ts"),
    "utf8",
  );
  const loader = readFileSync(
    join(ROOT, "apps/web/src/host/loader.ts"),
    "utf8",
  );
  const interfaceUis =
    loader.match(/const INTERFACE_UIS[^=]*=\s*\[([\s\S]*?)\n\];/)?.[1] ?? "";
  const packagesDir = join(ROOT, "packages");
  const found: string[] = [];
  const missing: string[] = [];
  for (const name of readdirSync(packagesDir)) {
    const manifest = join(packagesDir, name, "ui/package.json");
    if (!existsSync(manifest)) continue;
    const module = (
      JSON.parse(readFileSync(manifest, "utf8")) as { name: string }
    ).name;
    found.push(module);
    const quoted = `"${module}"`;
    if (!shared.includes(`${quoted}:`))
      missing.push(`${module}: SHARED_MODULES`);
    if (!exposed.includes(`${quoted}:`))
      missing.push(`${module}: exposeSharedModules`);
    if (!interfaceUis.includes(`plugin: ${quoted}`))
      missing.push(`${module}: INTERFACE_UIS`);
  }
  expect(found).toContain("@shelter/media");
  expect(missing).toEqual([]);
});
