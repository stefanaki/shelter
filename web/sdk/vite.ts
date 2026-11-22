// The Vite preset that builds a plugin UI (plugin-ui-plan decisions 6 and 17).
//
//     // <plugin>/ui/vite.config.ts
//     import { pluginUi } from "@shelter/sdk/vite";
//     export default pluginUi(import.meta.dirname);
//
// It builds `src/index.tsx` into `dist/`: content-hashed ES modules and a `manifest.json`
// the hub reads. React and the SDK are not bundled: imports of them point at the shell's
// copies under /sdk/v2/. A plugin's Tailwind classes are built into the shell's sheet, which
// scans plugin sources; its own CSS files become its sheet (docs/ui.md §7).
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import type { Plugin, UserConfig } from "vite";

export const SDK_MAJOR = 2;
export const SDK_BASE = `/sdk/v${SDK_MAJOR}`;

/** Modules the shell shares with plugin UIs, and the shim each one is served as. */
export const SHARED_MODULES: Record<string, string> = {
  react: "react.js",
  "react/jsx-runtime": "react-jsx-runtime.js",
  "@shelter/sdk": "sdk.js",
};

export interface UiManifest {
  entry: string; // file name in dist/, e.g. index-3f2a9c1b.js
  css: string[];
  sdk: number; // the SDK major it was built for
}

/** The whole Vite config for a plugin UI rooted at `root` (the plugin's `ui/` folder). */
export function pluginUi(root: string): UserConfig {
  return {
    root,
    base: "./", // files are served under /plugins/<plugin>/ui/; imports between them stay relative
    plugins: [react(), sharedModules(), manifest()],
    css: { postcss: { plugins: [] } },
    build: {
      outDir: resolve(root, "dist"),
      emptyOutDir: true,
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

/** dist/manifest.json: the entry file, its CSS (the plugin's own CSS files), and the SDK major. */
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
