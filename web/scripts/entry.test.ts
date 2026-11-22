// @vitest-environment node
import { compile } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const REPO = join(import.meta.dirname, "..", "..");
const STYLES = join(REPO, "web", "src", "styles");

// Every plugin UI's entry: the `ui/` folders under `plugins/` and `hub/src/shelter/`.
function pluginEntries(): string[] {
  return ["plugins", "hub/src/shelter"].flatMap((parent) =>
    readdirSync(join(REPO, parent))
      .map((name) => `${parent}/${name}/ui/src/index.tsx`)
      .filter((entry) => existsSync(join(REPO, entry))),
  );
}

describe("the Tailwind entry", () => {
  it("scans every plugin UI's sources but its tests, so their classes join the shell's sheet", async () => {
    // The shell's own build reads the entry the same way (@tailwindcss/vite).
    const compiler = await compile(readFileSync(join(STYLES, "app.css"), "utf8"), { base: STYLES, onDependency: () => {} });
    const scanner = new Scanner({ sources: compiler.sources });
    scanner.scan();
    const files = scanner.files.map((f) => relative(REPO, f));

    const entries = pluginEntries();
    expect(entries).toEqual(expect.arrayContaining(["plugins/k8s/ui/src/index.tsx", "hub/src/shelter/screen/ui/src/index.tsx"]));
    expect(files).toEqual(expect.arrayContaining(entries));
    expect(files.filter((f) => /^(plugins|hub)\//.test(f) && (/\.test\.tsx?$/.test(f) || f.includes("/dist/")))).toEqual([]);
  });
});
