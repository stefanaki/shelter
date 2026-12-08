// @vitest-environment node
import { compile } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const REPO = join(import.meta.dirname, "..");
const STYLES = join(REPO, "apps", "web", "src", "styles");
const UI_SOURCES = ["plugins/*/ui/src", "packages/*/ui/src"];

/** The entries of every plugin UI and every shared module. */
function uiEntries(): string[] {
  const entries = (parent: string, entry: (name: string) => string) =>
    readdirSync(join(REPO, parent))
      .map(entry)
      .filter((path) => existsSync(join(REPO, path)));
  return [
    ...entries("plugins", (name) => `plugins/${name}/ui/src/index.tsx`),
    "packages/ui/src/index.ts",
    ...entries("packages", (name) => `packages/${name}/ui/src/index.ts`),
  ];
}

describe("the Tailwind entry", () => {
  it("scans every plugin UI's and shared module's sources but their tests, so their classes join the shell's sheet", async () => {
    // The shell's own build reads the entry the same way (@tailwindcss/vite).
    const compiler = await compile(
      readFileSync(join(STYLES, "app.css"), "utf8"),
      { base: STYLES, onDependency: () => {} },
    );
    const sources = compiler.sources.map(
      (s) =>
        `${s.negated ? "not " : ""}${relative(REPO, join(s.base, s.pattern))}`,
    );
    expect(sources).toEqual(
      expect.arrayContaining(
        UI_SOURCES.flatMap((sources) => [
          `${sources}/**/*.{ts,tsx}`,
          `not ${sources}/**/*.test.{ts,tsx}`,
        ]).concat("not packages/ui/src/**/*.test.{ts,tsx}"),
      ),
    );

    const scanner = new Scanner({ sources: compiler.sources });
    scanner.scan();
    const files = scanner.files.map((f) => relative(REPO, f));
    expect(files).toEqual(expect.arrayContaining(uiEntries()));
    expect(
      files.filter(
        (f) =>
          /^(plugins|packages)\//.test(f) &&
          (/\.test\.tsx?$/.test(f) || f.includes("/dist/")),
      ),
    ).toEqual([]);
  });
});
