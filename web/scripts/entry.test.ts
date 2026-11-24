// @vitest-environment node
import { compile } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const REPO = join(import.meta.dirname, "..", "..");
const STYLES = join(REPO, "web", "src", "styles");
const UI_PARENTS = ["plugins", "interfaces"];

/** Every plugin and interface UI's entry. */
function uiEntries(): string[] {
  return UI_PARENTS.filter((parent) => existsSync(join(REPO, parent))).flatMap((parent) =>
    readdirSync(join(REPO, parent))
      .map((name) => `${parent}/${name}/ui/src/index.tsx`)
      .filter((entry) => existsSync(join(REPO, entry))),
  );
}

describe("the Tailwind entry", () => {
  it("scans every plugin and interface UI's sources but their tests, so their classes join the shell's sheet", async () => {
    // The shell's own build reads the entry the same way (@tailwindcss/vite).
    const compiler = await compile(readFileSync(join(STYLES, "app.css"), "utf8"), { base: STYLES, onDependency: () => {} });
    const sources = compiler.sources.map((s) => `${s.negated ? "not " : ""}${relative(REPO, join(s.base, s.pattern))}`);
    expect(sources).toEqual(
      expect.arrayContaining(
        UI_PARENTS.flatMap((parent) => [`${parent}/*/ui/src/**/*.{ts,tsx}`, `not ${parent}/*/ui/src/**/*.test.{ts,tsx}`]),
      ),
    );

    const scanner = new Scanner({ sources: compiler.sources });
    scanner.scan();
    const files = scanner.files.map((f) => relative(REPO, f));
    expect(files).toEqual(expect.arrayContaining(uiEntries()));
    expect(files.filter((f) => /^(plugins|interfaces)\//.test(f) && (/\.test\.tsx?$/.test(f) || f.includes("/dist/")))).toEqual([]);
  });
});
