// Loads plugin UI modules (docs/ui.md §7). `sync` and `connection` name each plugin's built
// entry (`/plugins/tapo/ui/index-3f2a.js`) and CSS; the module is imported once per URL, so
// a new URL (the plugin was updated) loads the new build and every slot it draws redraws
// with it. The shell loads the UI of every plugin in view: an entity's card may come from
// another plugin's UI, the one that registers its type, or from an interface's UI, which the
// shell builds in.
//
// In the dev server, plugins' UI sources are imported instead of their builds, so editing
// one hot-reloads. Tests register modules directly (`setLocalUis`).
import { CubeIcon } from "@phosphor-icons/react";
import { mediaUi } from "@shelter/media";
import type {
  Entity,
  EntityOut,
  EntityUi,
  IconType,
  PluginUi,
  UiOut,
} from "@shelter/sdk";
import { useEffect, useMemo } from "react";
import { create } from "zustand";
import { useHub } from "../core/hub";

export type Loaded =
  | { status: "none" } // the plugin has no UI
  | { status: "loading" }
  | { status: "ready"; ui: PluginUi; key: string }
  | { status: "failed"; error: string };

type Importer = () => Promise<{ default: PluginUi }>;

// A build that never answers would keep blank every card it might draw: `entryFor` waits for
// each UI that is still loading.
export const LOAD_TIMEOUT_MS = 10_000;

interface Modules {
  byKey: Record<string, Loaded>;
  /** By plugin id: its source (dev) or a test module. */
  local: Record<string, Importer>;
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
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(new Error(`${key}: no answer in ${LOAD_TIMEOUT_MS / 1000} s`)),
      LOAD_TIMEOUT_MS,
    );
  });
  Promise.race([importer(), timeout])
    .finally(() => clearTimeout(timer))
    .then(
      (module) =>
        module.default && typeof module.default === "object"
          ? settle({ status: "ready", ui: module.default, key })
          : settle({
              status: "failed",
              error: `${key}: its default export is not a PluginUi`,
            }),
      (error: unknown) => {
        console.error(`plugin UI ${key} failed to load`, error);
        settle({ status: "failed", error: String(error) });
      },
    );
}

function addStyles(urls: string[]): void {
  for (const href of urls) {
    if (document.querySelector(`link[data-plugin-css="${CSS.escape(href)}"]`))
      continue;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    link.dataset.pluginCss = href;
    document.head.appendChild(link);
  }
}

function importBuilt(built: UiOut): Importer {
  return () => {
    addStyles(built.css);
    return import(/* @vite-ignore */ built.entry) as Promise<{
      default: PluginUi;
    }>;
  };
}

/** Where a plugin's module comes from: its key and how to import it, or null for none. */
function sourceOf(
  plugin: string,
  local: Importer | undefined,
  built: UiOut | null | undefined,
): [string, Importer] | null {
  if (local) return [`local:${plugin}`, local];
  return built ? [built.entry, importBuilt(built)] : null;
}

/** One plugin's UI module, as far as it has loaded. */
export interface PluginModule {
  plugin: string;
  loaded: Loaded;
}

/** The interfaces' UIs: always ready, and ahead of the plugins', so `entryFor` finds an
 * interface's entry for an entity whose own type no UI registers. */
const INTERFACE_UIS: readonly PluginModule[] = [
  {
    plugin: "@shelter/media",
    loaded: { status: "ready", ui: mediaUi, key: "@shelter/media" },
  },
];

/** The interfaces' UIs, then the UI module of every plugin in view, in the hub's order,
 * loading each the first time. */
export function usePluginUis(): readonly PluginModule[] {
  const local = useModules((s) => s.local);
  const byKey = useModules((s) => s.byKey);
  const uis = useHub((s) => s.uis);
  useEffect(() => {
    for (const [plugin, built] of Object.entries(uis)) {
      const source = sourceOf(plugin, local[plugin], built);
      if (source) load(...source);
    }
  }, [local, uis]);
  return useMemo(
    () => [
      ...INTERFACE_UIS,
      ...Object.entries(uis).map(([plugin, built]) => {
        const source = sourceOf(plugin, local[plugin], built);
        const loaded: Loaded = source
          ? (byKey[source[0]] ?? { status: "loading" })
          : { status: "none" };
        return { plugin, loaded };
      }),
    ],
    [local, byKey, uis],
  );
}

/** One plugin's UI module, loading it the first time it is asked for. */
export function usePluginUi(plugin: string): Loaded {
  return (
    usePluginUis().find((m) => m.plugin === plugin)?.loaded ?? {
      status: "none",
    }
  );
}

/** How the shell draws an entity: the entry of its first type that a loaded UI registers,
 * with the module that registers it; none when no UI does; loading while a UI that might
 * register a type first is still loading. */
export type EntityEntry =
  | { status: "none" }
  | { status: "loading" }
  | {
      status: "ready";
      entry: EntityUi;
      type: string;
      plugin: string;
      key: string;
    };

/** Looks for each of `types` (most specific first) in each module (in `usePluginUis`'s order). */
export function entryFor(
  types: readonly string[],
  modules: readonly PluginModule[],
): EntityEntry {
  for (const type of types) {
    for (const { plugin, loaded } of modules) {
      if (loaded.status === "loading") return { status: "loading" };
      if (loaded.status !== "ready") continue;
      const entry = loaded.ui.entities?.[type];
      if (entry)
        return { status: "ready", entry, type, plugin, key: loaded.key };
    }
  }
  return { status: "none" };
}

/** The icon of the entry `found` for `entity`, else a box: for the card frame, the catalog
 * and the palette. */
export function entityIcon(entity: Entity, found: EntityEntry): IconType {
  return (
    (found.status === "ready" ? found.entry.icon?.(entity) : null) ?? CubeIcon
  );
}

/** The entry `entity` is drawn with (`entryFor`), loading every plugin's UI; none for no
 * entity. */
export function useEntityEntry(entity: EntityOut | undefined): EntityEntry {
  const modules = usePluginUis();
  const types = entity?.types;
  return useMemo(
    () => (types ? entryFor(types, modules) : { status: "none" }),
    [types, modules],
  );
}
