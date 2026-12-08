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
  breakpoint: Breakpoint;
  editing: boolean;
  catalogOpen: boolean;
  open(offers: Offer[]): void;
  setBreakpoint(bp: Breakpoint): void;
  edit(): void;
  done(offers: Offer[]): void;
  setCatalogOpen(open: boolean): void;
  setItems(items: Item[]): void;
  add(offer: Offer, offers: Offer[], at?: { x: number; y: number }): void;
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

export function resetDashboard(): void {
  useDashboard.setState({
    dashboard: null,
    breakpoint: "lg",
    editing: false,
    catalogOpen: false,
  });
}
