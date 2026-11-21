// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { flavorEntry, flavorName, flavors } from "./flavor.mjs";

describe("the build flavour", () => {
  it("knows the repository's flavours", () => {
    expect(flavors()).toEqual(["dusk", "shadcn"]);
  });

  it("is shadcn when SHELTER_FLAVOR is unset or empty", () => {
    expect(flavorName(undefined)).toBe("shadcn");
    expect(flavorName("")).toBe("shadcn");
  });

  it("resolves @shelter/flavor to the flavour's index.ts", () => {
    expect(flavorEntry("dusk")).toMatch(/web\/sdk\/src\/flavors\/dusk\/index\.ts$/);
  });

  it("refuses a name that is not a flavour", () => {
    expect(() => flavorEntry("solarized")).toThrow("SHELTER_FLAVOR=solarized: not a flavour (dusk, shadcn)");
  });

  it("counts only folders with an index.ts", () => {
    const dir = mkdtempSync(join(tmpdir(), "flavors-"));
    try {
      mkdirSync(join(dir, "draft"));
      mkdirSync(join(dir, "plain"));
      writeFileSync(join(dir, "plain", "index.ts"), "");
      expect(flavors(dir)).toEqual(["plain"]);
      expect(() => flavorName("draft", dir)).toThrow("not a flavour");
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});
