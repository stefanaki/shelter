// Loads plugin UI modules (plugin-ui-plan decisions 4, 18-20). The snapshot names each
// plugin's built entry (`/plugins/tapo/ui/index-3f2a.js`) and CSS; the module is imported
// once per URL, so a new URL (the plugin was updated) loads the new build and every slot of
// that plugin redraws with it.
//
// In the dev server, plugins' UI sources are imported instead of their builds, so editing
// one hot-reloads (sources.ts). Tests register modules directly (`setLocalUis`).
import type { PluginUi } from "@shelter/sdk";
import type { PluginUiOut } from "@shelter/sdk/v1";
import { useEffect } from "react";
import { create } from "zustand";
import { useHub } from "../core/hub";

export type Loaded =
  | { status: "none" } // the plugin has no UI: the fallback is its look
  | { status: "loading" }
  | { status: "ready"; ui: PluginUi; key: string }
  | { status: "failed"; error: string };

type Importer = () => Promise<{ default: PluginUi }>;

interface Modules {
  byKey: Record<string, Loaded>;
  local: Record<string, Importer>; // plugin id -> its source (dev) or a test module
}

const useModules = create<Modules>()(() => ({ byKey: {}, local: {} }));

/** Dev server and tests: these plugins' UIs come from here, not from the hub. */
export function setLocalUis(local: Record<string, Importer>): void {
  useModules.setState({ local, byKey: {} });
}

function load(key: string, importer: Importer): void {
  const { byKey } = useModules.getState();
  if (byKey[key]) return;
  useModules.setState({ byKey: { ...byKey, [key]: { status: "loading" } } });
  const settle = (loaded: Loaded) =>
    useModules.setState((s) => ({ byKey: { ...s.byKey, [key]: loaded } }));
  importer().then(
    (mod) =>
      typeof mod.default === "function"
        ? settle({ status: "ready", ui: mod.default, key })
        : settle({ status: "failed", error: `${key}: no default export` }),
    (err: unknown) => {
      console.error(`plugin UI ${key} failed to load`, err);
      settle({ status: "failed", error: String(err) });
    },
  );
}

function addStyles(urls: string[]): void {
  for (const href of urls) {
    if (document.querySelector(`link[data-plugin-css="${CSS.escape(href)}"]`)) continue;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    link.dataset.pluginCss = href;
    document.head.appendChild(link);
  }
}

function importBuilt(entry: PluginUiOut): Importer {
  return () => {
    addStyles(entry.css);
    return import(/* @vite-ignore */ entry.ui) as Promise<{ default: PluginUi }>;
  };
}

/** A plugin's UI module, loading it the first time it's asked for. */
export function usePluginUi(plugin: string): Loaded {
  const local = useModules((s) => s.local[plugin]);
  const built = useHub((s) => s.uis[plugin]);
  const key = local ? `local:${plugin}` : built?.ui;
  const loaded = useModules((s) => (key ? s.byKey[key] : undefined));
  useEffect(() => {
    // The store update re-renders every slot of this plugin when it's in.
    if (key && !loaded) load(key, local ?? importBuilt(built!));
  }, [key, loaded, local, built]);
  if (!key) return { status: "none" };
  return loaded ?? { status: "loading" };
}
