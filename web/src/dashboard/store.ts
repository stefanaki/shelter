// The dashboard on this device (docs/ui.md §8.2): its layouts in
// `localStorage["shelter.dashboard"]`, and edit mode. The header's buttons, the grid and the
// catalog share it.
import { create } from "zustand";
import {
  addItem,
  clampSize,
  COLUMNS,
  firstRun,
  layoutFor,
  parseDashboard,
  type Breakpoint,
  type Dashboard,
  type Item,
  type Offer,
} from "./layout";

export const STORAGE_KEY = "shelter.dashboard";

function read(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function write(dashboard: Dashboard): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(dashboard));
  } catch {
    // Private mode or full storage: the layout lives until the page closes.
  }
}

/** The stored dashboard, or the first-run one (stored at once, so the entities offered now
 * are known and later ones go to the catalog only). */
export function loadDashboard(offers: Offer[]): Dashboard {
  const stored = parseDashboard(read());
  if (stored) return stored;
  const fresh = firstRun(offers);
  write(fresh);
  return fresh;
}

interface DashboardState {
  dashboard: Dashboard | null;
  /** The breakpoint the grid draws now. */
  breakpoint: Breakpoint;
  editing: boolean;
  /** The phone's catalog Sheet. */
  catalogOpen: boolean;
  /** Read the stored dashboard once the offers are known. */
  open(offers: Offer[]): void;
  setBreakpoint(bp: Breakpoint): void;
  edit(): void;
  /** Leave edit mode: everything offered is now known, and the layouts are stored. */
  done(offers: Offer[]): void;
  setCatalogOpen(open: boolean): void;
  /** The current breakpoint's items, as the grid moved or resized them. */
  setItems(items: Item[]): void;
  add(offer: Offer, offers: Offer[], at?: { x: number; y: number }): void;
  /** The current breakpoint's layout as on first run; returns the items it replaced. */
  reset(offers: Offer[]): Item[];
  remove(entity: string, offers: Offer[]): void;
}

export const useDashboard = create<DashboardState>()((set, get) => {
  const current = (offers: Offer[]) => {
    const { dashboard, breakpoint } = get();
    return dashboard ? layoutFor(dashboard, breakpoint, offers) : [];
  };
  const put = (items: Item[]) => {
    const { dashboard, breakpoint } = get();
    if (dashboard)
      set({
        dashboard: {
          ...dashboard,
          layouts: { ...dashboard.layouts, [breakpoint]: items },
        },
      });
  };
  return {
    dashboard: null,
    breakpoint: "lg",
    editing: false,
    catalogOpen: false,
    open: (offers) => {
      if (!get().dashboard) set({ dashboard: loadDashboard(offers) });
    },
    setBreakpoint: (breakpoint) => set({ breakpoint }),
    edit: () => set({ editing: true }),
    done: (offers) => {
      const { dashboard } = get();
      if (!dashboard) return set({ editing: false, catalogOpen: false });
      const known = [
        ...new Set([...dashboard.known, ...offers.map((o) => o.entity)]),
      ];
      const next = { ...dashboard, known };
      write(next);
      set({ dashboard: next, editing: false, catalogOpen: false });
    },
    setCatalogOpen: (catalogOpen) => set({ catalogOpen }),
    setItems: put,
    add: (offer, offers, at) => {
      const items = current(offers).filter((it) => it.entity !== offer.entity);
      const columns = COLUMNS[get().breakpoint];
      const { w, h } = clampSize(
        offer.sizes.default[0],
        offer.sizes.default[1],
        offer.sizes,
        columns,
      );
      put(
        at
          ? [...items, { entity: offer.entity, x: at.x, y: at.y, w, h }]
          : addItem(items, offer.entity, w, h, columns),
      );
    },
    remove: (entity, offers) =>
      put(current(offers).filter((it) => it.entity !== entity)),
    reset: (offers) => {
      const before = current(offers);
      put(layoutFor(firstRun(offers), get().breakpoint, offers));
      return before;
    },
  };
});

/** Tests: forget the dashboard read from storage. */
export function resetDashboard(): void {
  useDashboard.setState({
    dashboard: null,
    breakpoint: "lg",
    editing: false,
    catalogOpen: false,
  });
}
