// What the dashboard may show, plugin by plugin in the hub's order (docs/ui.md §8.2): every
// entity whose entry gives a size, and every entity whose types no loaded UI registers, at the
// placeholder's sizes (§8.3).
import type { Entity } from "@shelter/sdk";
import {
  createContext,
  createElement,
  useContext,
  useMemo,
  type ReactNode,
} from "react";
import { useHub } from "../core/hub";
import { homeRows, type HomeRow } from "../core/view";
import { entryFor, usePluginUis, type PluginModule } from "../host/loader";
import { PLACEHOLDER_SIZES } from "../host/Slot";
import type { Offer } from "./layout";

export interface Offers {
  /** False until the first `sync` and until every plugin's UI has loaded or failed. */
  ready: boolean;
  offers: Offer[];
  /** The offers by plugin, for the catalog. */
  groups: HomeRow[];
}

/** The offers, given each plugin's UI module as far as it has loaded. */
export function offersFrom(
  rows: HomeRow[],
  entities: Record<string, Entity>,
  modules: readonly PluginModule[],
): Omit<Offers, "ready"> {
  const groups: HomeRow[] = [];
  const offers: Offer[] = [];
  for (const row of rows) {
    const sized = row.entities.flatMap((id) => {
      const entity = entities[id];
      if (!entity) return [];
      const found = entryFor(entity.types, modules);
      const sizes =
        found.status === "none"
          ? PLACEHOLDER_SIZES
          : found.status === "ready"
            ? found.entry.sizes
            : undefined;
      return sizes ? [{ entity: id, sizes }] : [];
    });
    offers.push(...sized);
    if (sized.length)
      groups.push({ ...row, entities: sized.map((o) => o.entity) });
  }
  return { offers, groups };
}

function useOffersOf(): Offers {
  const synced = useHub((s) => s.synced);
  const order = useHub((s) => s.order);
  const connections = useHub((s) => s.connections);
  const modules = usePluginUis();
  // Rebuilt when the entities, the connections or the modules change, not on state.
  return useMemo(() => {
    const entities = useHub.getState().entities;
    const ready = synced && modules.every((m) => m.loaded.status !== "loading");
    return {
      ready,
      ...offersFrom(homeRows(order, entities, connections), entities, modules),
    };
  }, [synced, order, connections, modules]);
}

const OffersContext = createContext<Offers | null>(null);

/** Computes the offers once for the shell; the grid, the catalog and the header read them
 * with `useOffers`. */
export function OffersProvider({ children }: { children: ReactNode }) {
  return createElement(
    OffersContext.Provider,
    { value: useOffersOf() },
    children,
  );
}

export function useOffers(): Offers {
  const offers = useContext(OffersContext);
  if (!offers) throw new Error("useOffers outside OffersProvider");
  return offers;
}
