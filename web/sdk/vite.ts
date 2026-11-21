// The Vite preset that builds a plugin UI (plugin-ui-plan decisions 6 and 17).
//
//     // <plugin>/ui/vite.config.ts
//     import { pluginUi } from "@shelter/sdk/vite";
//     export default pluginUi(import.meta.dirname);
//
// It builds `src/index.tsx` into `dist/`: content-hashed ES modules for Chromium 87 (the
// TV) and a `manifest.json` the hub reads. React, the focus manager and the SDK are not
// bundled: imports of them point at the shell's copies under /sdk/v1/. It runs no Tailwind:
// a plugin's look comes from the SDK (docs/ui.md §7). A plugin in REBUILT may hold no
// styling at all; the others keep their CSS modules until their slice.
import react from "@vitejs/plugin-react";
import { parse } from "acorn";
import { readdirSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { parseSync, type Plugin, type UserConfig } from "vite";

export const SDK_MAJOR = 1;
export const SDK_BASE = `/sdk/v${SDK_MAJOR}`;

/** Modules the shell shares with plugin UIs, and the shim each one is served as. */
export const SHARED_MODULES: Record<string, string> = {
  react: "react.js",
  "react/jsx-runtime": "react-jsx-runtime.js",
  "@noriginmedia/norigin-spatial-navigation": "norigin.js",
  "@shelter/sdk": "sdk.js",
};

export interface UiManifest {
  entry: string; // file name in dist/, e.g. index-3f2a9c1b.js
  css: string[];
  sdk: number; // the SDK major it was built for
}

/** Plugins whose UI is rebuilt on the SDK: their `src/` may hold no styling (docs/ui.md §7).
 * Each plugin's slice adds it; slice 30 removes the list. */
export const REBUILT: readonly string[] = ["tapo", "pipewire", "weather", "screen", "lgtv", "webcam", "k8s", "automation", "jellyfin", "spotify"];

export interface PluginUiOptions {
  /** Refuse styling in `src/` (docs/ui.md §7). Default: the plugin is in REBUILT. */
  styleFree?: boolean;
}

/** The whole Vite config for a plugin UI rooted at `root` (the plugin's `ui/` folder). */
export function pluginUi(root: string, options: PluginUiOptions = {}): UserConfig {
  const styleFree = options.styleFree ?? REBUILT.includes(basename(dirname(resolve(root))));
  return {
    root,
    base: "./", // files are served under /plugins/<plugin>/ui/; imports between them stay relative
    plugins: [react(), sharedModules(), manifest(), tvSyntax(), ...(styleFree ? [noStyling(root)] : [])],
    css: { modules: { localsConvention: "camelCaseOnly" }, postcss: { plugins: [] } },
    build: {
      outDir: resolve(root, "dist"),
      emptyOutDir: true,
      target: "chrome87",
      cssTarget: "chrome87",
      modulePreload: false,
      copyPublicDir: false,
      rolldownOptions: {
        input: { index: resolve(root, "src/index.tsx") },
        preserveEntrySignatures: "exports-only", // keep the default export
        output: {
          format: "es",
          entryFileNames: "[name]-[hash].js",
          chunkFileNames: "[name]-[hash].js",
          assetFileNames: "[name]-[hash][extname]",
        },
      },
    },
  };
}

/** Imports of the shared modules become imports of the shell's shims. */
export function sharedModules(): Plugin {
  return {
    name: "shelter:shared-modules",
    enforce: "pre",
    apply: "build",
    resolveId(id) {
      const shim = SHARED_MODULES[id];
      return shim ? { id: `${SDK_BASE}/${shim}`, external: true } : null;
    },
  };
}

/** dist/manifest.json: the entry file, its CSS, and the SDK major. */
function manifest(): Plugin {
  return {
    name: "shelter:ui-manifest",
    apply: "build",
    generateBundle(_, bundle) {
      const entry = Object.values(bundle).find((f) => f.type === "chunk" && f.isEntry);
      if (!entry || entry.type !== "chunk") this.error("no entry chunk");
      const css = [...(entry.viteMetadata?.importedCss ?? [])];
      const out: UiManifest = { entry: entry.fileName, css, sdk: SDK_MAJOR };
      this.emitFile({ type: "asset", fileName: "manifest.json", source: JSON.stringify(out, null, 2) + "\n" });
    },
  };
}

const STYLE_FILE = /\.(css|scss|sass|less|styl)(\?.*)?$/;
const STYLE_PROPS = new Set(["className", "style"]);

/** Fail the build on styling in the plugin's `src/`: a CSS file, a CSS import, or a
 * `className` or `style` prop (U5). */
export function noStyling(root: string): Plugin {
  const src = resolve(root, "src");
  const inSrc = (id: string) => id.startsWith(src + "/");
  return {
    name: "shelter:no-styling",
    enforce: "pre",
    buildStart() {
      for (const file of filesUnder(src)) {
        if (STYLE_FILE.test(file)) this.error(`${file}: a CSS file; plugin UIs use SDK components (docs/ui.md §7)`);
      }
    },
    resolveId(source, importer) {
      if (importer && inSrc(importer) && STYLE_FILE.test(source))
        this.error(`${importer}: imports ${source}; plugin UIs write no CSS (docs/ui.md §7)`);
      return null;
    },
    transform(code, id) {
      if (!inSrc(id) || !/\.[jt]sx$/.test(id)) return null;
      for (const prop of styleProps(parseSync(id, code).program)) {
        this.error(`${id}: a ${prop} prop; plugin UIs set SDK props, not styles (docs/ui.md §7)`);
      }
      return null;
    },
  };
}

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name));
}

/** The `className` and `style` JSX attributes in an AST. */
function styleProps(node: unknown, found: string[] = []): string[] {
  if (Array.isArray(node)) {
    for (const child of node) styleProps(child, found);
  } else if (node && typeof node === "object") {
    const n = node as { type?: string; name?: { name?: unknown } };
    if (n.type === "JSXAttribute" && typeof n.name?.name === "string" && STYLE_PROPS.has(n.name.name))
      found.push(n.name.name);
    for (const value of Object.values(node)) if (value && typeof value === "object") styleProps(value, found);
  }
  return found;
}

/** Fail the build if the output uses syntax the TV (Chromium 87) can't parse. */
export function tvSyntax(): Plugin {
  return {
    name: "shelter:tv-syntax",
    apply: "build",
    enforce: "post",
    generateBundle(_, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.type !== "chunk") continue;
        const problem = es2021Problem(file.code);
        if (problem) this.error(`${file.fileName}: not ES2021 (Chromium 87): ${problem}`);
      }
    },
  };
}

/** Why `code` isn't ES2021, or null if it is. */
export function es2021Problem(code: string): string | null {
  try {
    parse(code, { ecmaVersion: 2021, sourceType: "module" });
    return null;
  } catch (err) {
    const e = err as { message: string; pos?: number };
    const pos = e.pos ?? 0;
    return `${e.message} …${code.slice(Math.max(0, pos - 60), pos + 20)}…`;
  }
}
