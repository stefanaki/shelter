// @vitest-environment node
// The shell and plugin UIs serve phones and desktops only: the TV is its own app in webos/app/
// (docs/ui.md §8.4). No TV surface, spatial navigation or Chromium 87 build may come back.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..", "..");
const SELF = relative(ROOT, import.meta.filename);
const UI_CODE = ["web/*", "plugins/*/ui/*", "hub/src/shelter/*/ui/*"];
const TV = /norigin|useFocusable|\bSurface\b|chrome87|html\.tv/;

/** The files git tracks or would add under `pathspec`. */
function filesUnder(pathspec: string): string[] {
  const listed = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "--", pathspec], {
    cwd: ROOT,
    encoding: "utf8",
  });
  return listed.split("\n").filter((path) => path && path !== SELF && existsSync(join(ROOT, path)));
}

it.each(UI_CODE)("finds no TV surface in %s", (pathspec) => {
  const paths = filesUnder(pathspec);
  const found = paths.flatMap((path) =>
    readFileSync(join(ROOT, path), "utf8")
      .split("\n")
      .flatMap((line, i) => (TV.test(line) ? [`${path}:${i + 1}: ${line.trim()}`] : [])),
  );
  expect(paths.length).toBeGreaterThan(0);
  expect(found).toEqual([]);
});
