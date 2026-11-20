// The Vite preset that builds a plugin UI (plugin-ui-plan decisions 6 and 17).
//
//     // <plugin>/ui/vite.config.ts
//     import { pluginUi } from "@shelter/sdk/vite";
//     export default pluginUi(import.meta.dirname);
//
// It builds `src/index.tsx` into `dist/`: content-hashed ES modules for Chromium 87 (the
// TV), CSS modules only, and a `manifest.json` the hub reads. React, the focus manager and
// the SDK are not bundled: imports of them point at the shell's copies under /sdk/v1/.
import react from "@vitejs/plugin-react";
import { parse } from "acorn";
import { resolve } from "node:path";
import type { Plugin, UserConfig } from "vite";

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

/** The whole Vite config for a plugin UI rooted at `root` (the plugin's `ui/` folder). */
export function pluginUi(root: string): UserConfig {
  return {
    root,
    base: "./", // files are served under /plugins/<plugin>/ui/; imports between them stay relative
    plugins: [react(), sharedModules(), manifest(), tvSyntax()],
    css: { modules: { localsConvention: "camelCaseOnly" } },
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
