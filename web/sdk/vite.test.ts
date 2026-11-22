// @vitest-environment node
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";
import { afterEach, describe, expect, it } from "vitest";
import { pluginUi } from "./vite";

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

async function buildFixture(root: string) {
  // Vitest sets NODE_ENV=test, which makes the React plugin emit the dev JSX runtime.
  const env = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    await build({ ...pluginUi(root), logLevel: "silent", configFile: false });
  } finally {
    process.env.NODE_ENV = env;
  }
}

/** The built sheets' text, and the CSS the manifest lists. */
async function built(root: string) {
  await buildFixture(root);
  const dist = join(root, "dist");
  const manifest = JSON.parse(readFileSync(join(dist, "manifest.json"), "utf8")) as { css: string[] };
  const sheets = readdirSync(dist).filter((f) => f.endsWith(".css"));
  return { listed: manifest.css, sheets, css: sheets.map((f) => readFileSync(join(dist, f), "utf8")).join("\n") };
}

const PLAIN = `
import { Stack, Text, type PluginUi } from "@shelter/sdk";
export default {
  card: ({ entity }) => <Stack gap={2}><Text role="title">{entity.name}</Text></Stack>,
} satisfies PluginUi;
`;

const STYLED = `
import { Stack, type PluginUi } from "@shelter/sdk";
import css from "./Row.module.css";
import "./look.css";
export default {
  card: () => <Stack className="line-clamp-2"><img className={\`bg-muted \${css.thumb}\`} /></Stack>,
} satisfies PluginUi;
`;

const CLASSES_ONLY = `
import { Text, type PluginUi } from "@shelter/sdk";
export default {
  card: () => <Text className="line-clamp-2"><img className="aspect-video bg-muted" /></Text>,
} satisfies PluginUi;
`;

describe("pluginUi", () => {
  it("puts the plugin's own CSS files in the manifest's one sheet, and no Tailwind", async () => {
    const root = fixture({
      "index.tsx": STYLED,
      "Row.module.css": ".thumb { object-fit: cover; }",
      "look.css": ".news-rule { color: var(--muted-foreground); }",
    });
    const { listed, sheets, css } = await built(root);

    expect(listed).toEqual(sheets);
    expect(sheets).toHaveLength(1);
    expect(css).toMatch(/\._thumb_\w+\{object-fit:cover\}/);
    expect(css).toMatch(/\.news-rule\{color:var\(--muted-foreground\)\}/);
    // Its Tailwind classes are the shell's.
    expect(css).not.toMatch(/line-clamp|bg-muted|tailwindcss/);
  });

  it.each([
    ["no classes and no CSS", PLAIN],
    ["Tailwind classes and no CSS", CLASSES_ONLY],
  ])("emits no sheet for a plugin with %s", async (_, index) => {
    const { listed, sheets } = await built(fixture({ "index.tsx": index }));

    expect(sheets).toEqual([]);
    expect(listed).toEqual([]);
  });
});
