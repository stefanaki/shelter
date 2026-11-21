// @vitest-environment node
// The shell and plugin UIs serve phones and desktops only: the TV is its own app in webos/app/
// (docs/ui.md §8.4). No TV surface, spatial navigation or `chrome87` build may come back, nor
// layout written for the TV's browser in the SDK's compositions or the shell.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..", "..");
const SELF = relative(ROOT, import.meta.filename);
const UI_CODE = ["web/*", "plugins/*/ui/*", "hub/src/shelter/*/ui/*"];
const TV = /norigin|useFocusable|\bSurface\b|chrome87|html\.tv/;
// Registry components and the chat's elements leave Chromium 87 in slices 37d2 and 37d4.
const LAYOUT_CODE = ["web/sdk/src/components/shelter/*", "web/src/*"];
const LAYOUT_LATER = "web/src/chat/elements/";
const CHROMIUM_87 = /chromium ?87/i;

/** The files git tracks or would add under `pathspec`. */
function filesUnder(pathspec: string): string[] {
  const listed = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "--", pathspec], {
    cwd: ROOT,
    encoding: "utf8",
  });
  return listed.split("\n").filter((path) => path && path !== SELF && existsSync(join(ROOT, path)));
}

/** Each line of `paths` that `pattern` matches, as `path:line: text`. */
function linesMatching(paths: string[], pattern: RegExp): string[] {
  return paths.flatMap((path) =>
    readFileSync(join(ROOT, path), "utf8")
      .split("\n")
      .flatMap((line, i) => (pattern.test(line) ? [`${path}:${i + 1}: ${line.trim()}`] : [])),
  );
}

it.each(UI_CODE)("finds no TV surface in %s", (pathspec) => {
  const paths = filesUnder(pathspec);
  expect(paths.length).toBeGreaterThan(0);
  expect(linesMatching(paths, TV)).toEqual([]);
});

it.each(LAYOUT_CODE)("finds no Chromium 87 layout in %s", (pathspec) => {
  const paths = filesUnder(pathspec).filter((path) => !path.startsWith(LAYOUT_LATER));
  expect(paths.length).toBeGreaterThan(0);
  expect(linesMatching(paths, CHROMIUM_87)).toEqual([]);
});
