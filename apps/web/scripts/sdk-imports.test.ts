// @vitest-environment node
// The SDK is the base every UI builds on: the interface UIs import it, never the other way.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { expect, it } from "vitest";

const SDK = join(import.meta.dirname, "..", "..", "..", "packages", "ui");
const SPECIFIER = /\b(?:from|import)\s*\(?\s*["']([^"']+)["']/g;

/** Whether `specifier`, imported by the SDK's file `path`, leaves the SDK: another
 * `@shelter/` package, or a relative path out of packages/ui. */
function leavesTheSdk(path: string, specifier: string): boolean {
  if (specifier.startsWith("@shelter/"))
    return !/^@shelter\/sdk(\/|$)/.test(specifier);
  if (!specifier.startsWith(".")) return false;
  return relative(SDK, resolve(SDK, dirname(path), specifier)).startsWith("..");
}

it("the SDK imports no interface UI", () => {
  const sources = readdirSync(SDK, {
    recursive: true,
    encoding: "utf8",
  }).filter(
    (path) => /\.(ts|tsx|mjs)$/.test(path) && !path.includes("node_modules"),
  );
  expect(sources.length).toBeGreaterThan(0);
  const importing = sources.flatMap((path) =>
    [...readFileSync(join(SDK, path), "utf8").matchAll(SPECIFIER)]
      .map((match) => match[1]!)
      .filter((specifier) => leavesTheSdk(path, specifier))
      .map((specifier) => `${path}: ${specifier}`),
  );
  expect(importing).toEqual([]);
});
