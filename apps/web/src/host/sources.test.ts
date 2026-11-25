import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { setLocalUis } from "./loader";
import { loadSourceUis } from "./sources";

vi.mock("./loader", () => ({ setLocalUis: vi.fn() }));

const PLUGINS = join(import.meta.dirname, "..", "..", "..", "..", "plugins");

test("the dev server registers each plugin's UI from its sources", () => {
  const withUi = readdirSync(PLUGINS).filter((plugin) =>
    existsSync(join(PLUGINS, plugin, "ui", "src", "index.tsx")),
  );

  loadSourceUis();

  const [local] = vi.mocked(setLocalUis).mock.calls[0]!;
  expect(withUi).toContain("tapo");
  expect(Object.keys(local).sort()).toEqual(withUi.sort());
});
