// @vitest-environment node
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";
import { afterEach, describe, expect, it } from "vitest";
import { SHARED_MODULES } from "./shared-modules";
import { pluginUi } from "./vite";

let dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  dirs = [];
});

/** A plugin UI in a temporary folder: `files` relative to its `src/`. */
function fixture(files: Record<string, string>): string {
  const root = join(
    mkdtempSync(join(tmpdir(), "shelter-ui-")),
    "fixture",
    "ui",
  );
  dirs.push(root);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(root, "src", name, ".."), { recursive: true });
    writeFileSync(join(root, "src", name), text);
  }
  return root;
}

async function buildFixture(
  root: string,
  options: Parameters<typeof pluginUi>[1] = {},
) {
  // Vitest sets NODE_ENV=test, which makes the React plugin emit the dev JSX runtime.
  const env = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    await build({
      ...pluginUi(root, options),
      logLevel: "silent",
      configFile: false,
    });
  } finally {
    process.env.NODE_ENV = env;
  }
}

/** The built sheets' text, and the CSS the manifest lists. */
interface Manifest {
  entry: string;
  css: string[];
  sdk: number;
  pages: unknown[];
}

async function built(
  root: string,
  options: Parameters<typeof pluginUi>[1] = {},
) {
  await buildFixture(root, options);
  const dist = join(root, "dist");
  const manifest = JSON.parse(
    readFileSync(join(dist, "manifest.json"), "utf8"),
  ) as Manifest;
  const sheets = readdirSync(dist).filter((f) => f.endsWith(".css"));
  const css = sheets.map((f) => readFileSync(join(dist, f), "utf8")).join("\n");
  const entry = readFileSync(join(dist, manifest.entry), "utf8");
  return { manifest, listed: manifest.css, sheets, css, entry };
}

const PLAIN = `
import { useEntity, type PluginUi } from "@shelter/sdk";
function Name({ id }: { id: string }) {
  return <p>{useEntity(id)?.name}</p>;
}
export default {
  entities: { "news.feed": { card: ({ entity }) => <Name id={entity.id} /> } },
} satisfies PluginUi;
`;

const STYLED = `
import type { PluginUi } from "@shelter/sdk";
import css from "./Row.module.css";
import "./look.css";
export default {
  entities: { "news.feed": { card: () => <div className="line-clamp-2"><img className={\`bg-muted \${css.thumb}\`} /></div> } },
} satisfies PluginUi;
`;

const CLASSES_ONLY = `
import type { PluginUi } from "@shelter/sdk";
export default {
  entities: { "news.feed": { card: () => <p className="line-clamp-2"><img className="aspect-video bg-muted" /></p> } },
} satisfies PluginUi;
`;

const COMPONENTS = `
import { Button, RangeSlider, Stack, Text, useEntity, type PluginUi } from "@shelter/sdk";
function Lamp({ id }: { id: string }) {
  const lamp = useEntity(id);
  if (!lamp) return null;
  return (
    <Stack gap={2}>
      <Text role="title">{lamp.name}</Text>
      <RangeSlider entity={lamp} range="brightness_range" label="Brightness" value={null} onCommit={() => undefined} />
      <Button variant="outline">Off</Button>
    </Stack>
  );
}
export default {
  entities: { "tapo.light": { card: ({ entity }) => <Lamp id={entity.id} /> } },
} satisfies PluginUi;
`;

/** A UI that uses every shared module. */
const SHARED = Object.keys(SHARED_MODULES);
const ALL_SHARED = [
  ...SHARED.map(
    (module, i) => `import * as shared${i} from ${JSON.stringify(module)};`,
  ),
  `export default { pages: [], shared: [${SHARED.map((_, i) => `shared${i}`).join(", ")}] };`,
].join("\n");

// Named apart from its import, so the dependency test does not read the SDK importing it.
const MEDIA = "@shelter/media";
const REMOTE = `
import { DPad } from ${JSON.stringify(MEDIA)};
import type { PluginUi } from "@shelter/sdk";
const KEYS = { up: "Up", down: "Down", left: "Left", right: "Right", ok: "OK" };
export default {
  entities: { "tv.remote": { card: () => <DPad label="Remote" keys={KEYS} onPress={() => undefined} /> } },
} satisfies PluginUi;
`;

const LIBRARY = {
  id: "library",
  title: { en: "Library", el: "Βιβλιοθήκη" },
  icon: "books",
  guests: true,
};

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

  it("lists the pages it is given in the manifest, with the SDK major", async () => {
    const { manifest } = await built(fixture({ "index.tsx": PLAIN }), {
      pages: [LIBRARY],
    });

    expect(manifest.pages).toEqual([LIBRARY]);
    expect(manifest.sdk).toBe(3);
  });

  it("lists no pages when it is given none", async () => {
    const { manifest } = await built(fixture({ "index.tsx": PLAIN }));

    expect(manifest.pages).toEqual([]);
  });

  it("imports React and the SDK from the shell's shims, and bundles neither", async () => {
    const { entry } = await built(fixture({ "index.tsx": PLAIN }));

    expect(entry).toContain('from"/sdk/v3/sdk.js"');
    expect(entry).toContain('from"/sdk/v3/react-jsx-runtime.js"');
    expect(entry).not.toMatch(/useSyncExternalStore|createElement/);
  });

  it("imports each shared module from its shim, and bundles none of them", async () => {
    const { entry } = await built(fixture({ "index.tsx": ALL_SHARED }));

    for (const shim of Object.values(SHARED_MODULES))
      expect(entry).toContain(`from"/sdk/v3/${shim}"`);
    expect(entry).not.toMatch(/useSyncExternalStore|twMerge|hls/);
  });

  it("takes the media parts from the shell's shim, and bundles none of them", async () => {
    const { entry } = await built(fixture({ "index.tsx": REMOTE }));

    expect(entry).toMatch(/import\{DPad( as \w+)?\}from"\/sdk\/v3\/media\.js"/);
    expect(entry).not.toMatch(/aria-label|grid-cols-3|rounded-full/);
  });

  it("takes the SDK's components from the shell's shim, and bundles none of them", async () => {
    const { entry, sheets } = await built(fixture({ "index.tsx": COMPONENTS }));

    const sdk = /import\{([^}]*)\}from"\/sdk\/v3\/sdk\.js"/.exec(entry);
    const names = sdk![1]!.split(",").map((s) => s.split(" as ")[0]);
    expect(names.sort()).toEqual([
      "Button",
      "RangeSlider",
      "Stack",
      "Text",
      "useEntity",
    ]);
    // Radix, Tailwind's class merging and the components' own code stay in the shell's copy.
    expect(entry).not.toMatch(/radix|twMerge|data-slot/);
    expect(sheets).toEqual([]);
  });

  it("loads in Node itself, as a plugin UI's Vite config imports it from node_modules", () => {
    const preset = join(import.meta.dirname, "vite.ts");
    const script = `const { pluginUi } = await import(${JSON.stringify(preset)}); console.log(typeof pluginUi);`;

    expect(
      execFileSync(process.execPath, ["--input-type=module", "-e", script], {
        encoding: "utf8",
        timeout: 10000,
      }).trim(),
    ).toBe("function");
  });
});
