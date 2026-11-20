// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";
import { afterEach, describe, expect, it } from "vitest";
import { pluginUi, type PluginUiOptions } from "./vite";

let dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  dirs = [];
});

/** A plugin UI in a temporary folder: `files` relative to its `src/`. */
function fixture(files: Record<string, string>): string {
  const root = join(mkdtempSync(join(tmpdir(), "shelter-ui-")), "fixture", "ui");
  dirs.push(root);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(root, "src", name, ".."), { recursive: true });
    writeFileSync(join(root, "src", name), text);
  }
  return root;
}

async function buildFixture(root: string, options: PluginUiOptions = { styleFree: true }) {
  // Vitest sets NODE_ENV=test, which makes the React plugin emit the dev JSX runtime.
  const env = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    await build({ ...pluginUi(root, options), logLevel: "silent", configFile: false });
  } finally {
    process.env.NODE_ENV = env;
  }
}

const STYLE_FREE = `
import { Stack, Text, type PluginUi } from "@shelter/sdk";
export default {
  card: ({ entity }) => <Stack gap={2}><Text role="title">{entity.name}</Text></Stack>,
} satisfies PluginUi;
`;

describe("pluginUi for a rebuilt plugin", () => {
  it("builds a styling-free UI and emits no CSS", async () => {
    const root = fixture({ "index.tsx": STYLE_FREE });
    await buildFixture(root);
    const { readdirSync, readFileSync } = await import("node:fs");
    const files = readdirSync(join(root, "dist"));
    expect(files.some((f) => f.endsWith(".css"))).toBe(false);
    expect(JSON.parse(readFileSync(join(root, "dist", "manifest.json"), "utf8")).css).toEqual([]);
  });

  it.each([
    ["a className prop", { "index.tsx": `export default { card: () => <div className="p-4" /> };` }, /className prop/],
    ["a style prop", { "index.tsx": `export default { card: () => <div style={{ color: "red" }} /> };` }, /style prop/],
    [
      "a CSS import",
      { "index.tsx": `import "./look.css";\nexport default {};`, "look.css": "" },
      /CSS file|imports \.\/look\.css/,
    ],
    [
      "a CSS module import",
      { "index.tsx": `import css from "./card.module.css";\nexport default { card: () => css.x };` },
      /imports \.\/card\.module\.css/,
    ],
    ["a CSS file in src/", { "index.tsx": STYLE_FREE, "parts/extra.css": "a {}" }, /extra\.css: a CSS file/],
  ])("refuses %s", async (_, files, message) => {
    await expect(buildFixture(fixture(files))).rejects.toThrow(message);
  });
});

describe("pluginUi for a plugin not rebuilt yet", () => {
  it("keeps its className props and CSS modules by default (it is not in REBUILT)", async () => {
    const root = fixture({
      "index.tsx": `import css from "./card.module.css";\nexport default { card: () => <div className={css.card} /> };`,
      "card.module.css": ".card { padding: 1rem }",
    });
    await buildFixture(root, {}); // the plugin folder is "fixture", not in REBUILT
    const { readdirSync } = await import("node:fs");
    expect(readdirSync(join(root, "dist")).some((f) => f.endsWith(".css"))).toBe(true);
  });
});
