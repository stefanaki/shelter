// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SDK_BASE, SHARED_MODULES } from "../../packages/ui/shared-modules";
import { writeShims } from "./shims.mjs";

const dirs: string[] = [];

function scratch(): string {
  const dir = mkdtempSync(join(tmpdir(), "shims-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

const NAMES = {
  react: ["useState", "default"],
  "react/jsx-runtime": ["jsx", "jsxs"],
  "@shelter/sdk": ["call", "useEntity"],
  "@shelter/media": ["PlayerCard", "mediaUi"],
};

describe("the shims", () => {
  it("writes one file per shared module under SDK_BASE", () => {
    const dist = scratch();
    const written = writeShims(dist, SDK_BASE, SHARED_MODULES, NAMES);
    expect(SDK_BASE).toBe("/sdk/v3");
    expect(written.map((path) => relative(dist, path)).sort()).toEqual(
      Object.values(SHARED_MODULES)
        .map((file) => `sdk/v3/${file}`)
        .sort(),
    );
    const sdk = readFileSync(
      join(dist, "sdk", "v3", SHARED_MODULES["@shelter/sdk"]!),
      "utf8",
    );
    expect(sdk).toContain('const m = window.__shelter["@shelter/sdk"];');
    expect(sdk).toContain("export const { call, useEntity } = m;");
    const media = readFileSync(
      join(dist, "sdk", "v3", SHARED_MODULES["@shelter/media"]!),
      "utf8",
    );
    expect(media).toContain('const m = window.__shelter["@shelter/media"];');
    expect(media).toContain("export const { PlayerCard, mediaUi } = m;");
  });

  it("refuses a shared module with no export names, and writes nothing", () => {
    const dist = scratch();
    expect(() =>
      writeShims(
        dist,
        SDK_BASE,
        { ...SHARED_MODULES, "@shelter/news": "news.js" },
        NAMES,
      ),
    ).toThrow("no export names for the shared module @shelter/news");
    expect(() => readFileSync(join(dist, "sdk", "v3", "sdk.js"))).toThrow();
  });
});
