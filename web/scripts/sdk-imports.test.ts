// @vitest-environment node
// The SDK is the base every UI builds on: the interface UIs import it, never the other way.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const SDK = join(import.meta.dirname, "..", "..", "packages", "ui");
const INTERFACE_UI = /from\s+["']@shelter\/(?!sdk\b)|\.\.\/media\//;

it("the SDK imports no interface UI", () => {
  const sources = readdirSync(SDK, {
    recursive: true,
    encoding: "utf8",
  }).filter(
    (path) => /\.(ts|tsx|mjs)$/.test(path) && !path.includes("node_modules"),
  );
  expect(sources.length).toBeGreaterThan(0);
  const importing = sources.filter((path) =>
    INTERFACE_UI.test(readFileSync(join(SDK, path), "utf8")),
  );
  expect(importing).toEqual([]);
});
