// @vitest-environment node
// The shell and plugin UIs serve phones and desktops only: the TV is its own app in apps/tv/app/
// (docs/ui.md §8.4). No TV surface, spatial navigation or `chrome87` build may come back, nor
// code written for the TV's browser or Tailwind 3 in the components of the SDK or an
// interface, or in the shell.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const SELF = relative(ROOT, import.meta.filename);
const UI_CODE = ["apps/web/*", "packages/*", "plugins/*/ui/*"];
const TV = /norigin|useFocusable|\bSurface\b|chrome87|html\.tv/;
// Every npm package in packages/ but the SDK is an interface UI.
const INTERFACE_UIS = readdirSync(join(ROOT, "packages")).filter(
  (name) =>
    name !== "ui" && existsSync(join(ROOT, "packages", name, "package.json")),
);
const LAYOUT_CODE = [
  "packages/ui/src/components/ui/*",
  "packages/ui/src/components/shelter/*",
  ...INTERFACE_UIS.map((name) => `packages/${name}/src/*`),
  "apps/web/src/*",
];
const OLD_TARGET = /chromium ?87|tailwind ?3\b/i;

/** The files git tracks or would add under `pathspec`. */
function filesUnder(pathspec: string): string[] {
  const listed = execFileSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard", "--", pathspec],
    {
      cwd: ROOT,
      encoding: "utf8",
    },
  );
  return listed
    .split("\n")
    .filter((path) => path && path !== SELF && existsSync(join(ROOT, path)));
}

/** Each line of `paths` that `pattern` matches, as `path:line: text`. */
function linesMatching(paths: string[], pattern: RegExp): string[] {
  return paths.flatMap((path) =>
    readFileSync(join(ROOT, path), "utf8")
      .split("\n")
      .flatMap((line, i) =>
        pattern.test(line) ? [`${path}:${i + 1}: ${line.trim()}`] : [],
      ),
  );
}

it.each(UI_CODE)("finds no TV surface in %s", (pathspec) => {
  const paths = filesUnder(pathspec);
  expect(paths.length).toBeGreaterThan(0);
  expect(linesMatching(paths, TV)).toEqual([]);
});

it.each(LAYOUT_CODE)(
  "finds no Chromium 87 or Tailwind 3 code in %s",
  (pathspec) => {
    const paths = filesUnder(pathspec);
    expect(paths.length).toBeGreaterThan(0);
    expect(linesMatching(paths, OLD_TARGET)).toEqual([]);
  },
);
