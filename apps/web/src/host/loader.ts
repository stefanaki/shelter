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

type Loaded =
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
  local: Record<string, Importer>;
}

const useModules = create<Modules>()(() => ({ byKey: {}, local: {} }));

export function setLocalUis(local: Record<string, Importer>): void {
  useModules.setState({ local, byKey: {} });
}

/** Forget failed loads so a reconnect tries them again. */
export function retryFailedPluginUis(): void {
  useModules.setState((s) => {
    const next = Object.fromEntries(
      Object.entries(s.byKey).filter(
        ([, loaded]) => loaded.status !== "failed",
      ),
    );
    return Object.keys(next).length === Object.keys(s.byKey).length
      ? s
      : { byKey: next };
  });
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

function sourceOf(
  plugin: string,
  local: Importer | undefined,
  built: UiOut | null | undefined,
): [string, Importer] | null {
  if (local) return [`local:${plugin}`, local];
  return built ? [built.entry, importBuilt(built)] : null;
}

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

export function entryFor(
  types: readonly string[],
  modules: readonly PluginModule[],
): EntityEntry {
  for (const type of types) {
    // Check the type's own plugin first so an unrelated loading plugin never blocks it.
    const owner = type.split(".")[0];
    const owned = modules.find((m) => m.plugin === owner);
    if (owned?.loaded.status === "ready") {
      const entry = owned.loaded.ui.entities?.[type];
      if (entry)
        return {
          status: "ready",
          entry,
          type,
          plugin: owned.plugin,
          key: owned.loaded.key,
        };
    }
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
  if (found.status !== "ready" || !found.entry.icon) return CubeIcon;
  try {
    return found.entry.icon(entity) ?? CubeIcon;
  } catch (err) {
    console.error(`entity icon for ${entity.id} failed`, err);
    return CubeIcon;
  }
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
