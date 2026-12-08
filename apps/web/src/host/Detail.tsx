import {
  DetailRouteContext,
  ResponsiveDialog,
  type DetailPlace,
  type DetailRoute,
} from "@shelter/sdk";
import { useMemo, type ReactNode } from "react";
import { create } from "zustand";
import { useHub } from "../core/hub";
import { useEntityEntry } from "./loader";
import { EntityDetail } from "./Slot";

interface DetailState {
  places: DetailPlace[];
  returnedFrom: DetailPlace | null;
  arrived: boolean;
  open(entity: string): void;
  push(place: DetailPlace): void;
  back(): void;
  close(): void;
}

export const useDetail = create<DetailState>()((set) => ({
  places: [],
  returnedFrom: null,
  arrived: false,
  open: (entity) =>
    set({ places: [{ entity, at: null }], returnedFrom: null, arrived: false }),
  push: (place) =>
    set((state) => ({
      places: [...state.places, place],
      returnedFrom: null,
      arrived: false,
    })),
  back: () =>
    set((state) => ({
      places: state.places.slice(0, -1),
      returnedFrom: state.places.at(-1) ?? null,
      arrived: true,
    })),
  close: () => set({ places: [], returnedFrom: null, arrived: false }),
}));

function arrive(): boolean {
  if (useDetail.getState().arrived) return false;
  useDetail.setState({ arrived: true });
  return true;
}

export function shownDetail(state: DetailState): string | null {
  return state.places.at(-1)?.entity ?? null;
}

export function DetailDialog() {
  const places = useDetail((s) => s.places);
  const close = useDetail((s) => s.close);
  const back = useDetail((s) => s.back);
  const place = places.at(-1);
  const entity = useHub((s) => (place ? s.entities[place.entity] : undefined));
  const found = useEntityEntry(entity);
  if (!place || !entity) return null;
  // Opened once the UI that draws it is in, so the dialog takes its size once; a detail
  // opened over another waits inside it.
  if (found.status === "loading" && places.length === 1) return null;
  const size =
    found.status === "ready" && found.entry.detail
      ? found.entry.detailSize
      : undefined;
  return (
    <ResponsiveDialog
      open
      onOpenChange={(open) => !open && close()}
      title={entity.name}
      size={size}
      back={places.length > 1 ? back : undefined}
      scrollKey={places.length}
    >
      <EntityDetail
        // Each step draws its detail afresh, also one entity's detail over its own.
        key={places.length}
        entity={entity}
        at={place.at}
        close={close}
      />
    </ResponsiveDialog>
  );
}

export function DetailRoutes({ children }: { children: ReactNode }) {
  const push = useDetail((s) => s.push);
  const returnedFrom = useDetail((s) => s.returnedFrom);
  const route = useMemo<DetailRoute>(
    () => ({ open: push, returnedFrom, arrive }),
    [push, returnedFrom],
  );
  return (
    <DetailRouteContext.Provider value={route}>
      {children}
    </DetailRouteContext.Provider>
  );
}
