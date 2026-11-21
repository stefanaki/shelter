// What the dashboard may show, plugin by plugin in the hub's order (docs/ui.md §8.2): every
// entity whose plugin gives its type a size, and every entity of a plugin with no UI or a
// failed one, at the fallback card's sizes (§8.3).
import type { EntityOut, PluginUi } from "@shelter/sdk";
import { createContext, createElement, useContext, useMemo, type ReactNode } from "react";
import { useHub } from "../core/hub";
import { homeRows, type HomeRow } from "../core/view";
import { usePluginUis, type Loaded } from "../host/loader";
import { PLACEHOLDER_SIZES } from "../host/Slot";
import type { Offer } from "./layout";

export interface Offers {
  /** False until every plugin's UI has loaded or failed. */
  ready: boolean;
  offers: Offer[];
  /** The offers by plugin, for the catalog. */
  groups: HomeRow[];
  uis: Record<string, PluginUi | null>;
}

/** The offers, given each plugin's loaded UI. */
export function offersFrom(
  rows: HomeRow[],
  entities: Record<string, EntityOut>,
  loaded: Record<string, Loaded | undefined>,
): Omit<Offers, "ready"> {
  const uis: Record<string, PluginUi | null> = {};
  const groups: HomeRow[] = [];
  const offers: Offer[] = [];
  for (const row of rows) {
    const l = loaded[row.plugin];
    const ui = l?.status === "ready" ? l.ui : null;
    uis[row.plugin] = ui;
    const fallback = l?.status === "none" || l?.status === "failed";
    const sized = row.entities.flatMap((id) => {
      const e = entities[id];
      const sizes = e && (fallback ? PLACEHOLDER_SIZES : ui?.sizes?.[e.type]);
      return sizes ? [{ entity: id, sizes }] : [];
    });
    offers.push(...sized);
    if (sized.length) groups.push({ ...row, entities: sized.map((o) => o.entity) });
  }
  return { offers, groups, uis };
}

function useOffersOf(): Offers {
  const synced = useHub((s) => s.synced);
  const order = useHub((s) => s.order);
  const connections = useHub((s) => s.connections);
  // Rebuilt when the entities or connections change, not on state.
  const rows = useMemo(() => homeRows(order, useHub.getState().entities, connections, []), [order, connections]);
  const plugins = useMemo(() => rows.map((r) => r.plugin), [rows]);
  const loaded = usePluginUis(plugins);
  const key = plugins.map((p) => `${p}:${loaded[p]?.status}`).join(",");
  return useMemo(() => {
    const ready = synced && plugins.every((p) => loaded[p]?.status !== "loading");
    return { ready, ...offersFrom(rows, useHub.getState().entities, loaded) };
    // `key` stands for `loaded`, which is a new object on every render.
  }, [synced, rows, plugins, key]);
}

const OffersContext = createContext<Offers | null>(null);

/** Computes the offers once for the shell; the grid, the catalog, the header and the palette
 * read them with `useOffers`. */
export function OffersProvider({ children }: { children: ReactNode }) {
  return createElement(OffersContext.Provider, { value: useOffersOf() }, children);
}

export function useOffers(): Offers {
  const offers = useContext(OffersContext);
  if (!offers) throw new Error("useOffers outside OffersProvider");
  return offers;
}
