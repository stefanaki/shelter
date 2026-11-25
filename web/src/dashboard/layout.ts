// The dashboard's layouts (docs/ui.md §8.2): one per breakpoint, stored on the device. Pure
// functions; the grid and the store call them.
import type { CardSizes } from "@shelter/sdk";
import { z } from "zod";

const BREAKPOINTS = ["lg", "md", "sm"] as const; // widest first
export type Breakpoint = (typeof BREAKPOINTS)[number];
/** Each breakpoint's least main-column width, in px. */
const MIN_WIDTH: Record<Breakpoint, number> = { lg: 1200, md: 768, sm: 0 };
export const COLUMNS: Record<Breakpoint, number> = { lg: 12, md: 8, sm: 4 };

export interface Item {
  entity: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Layouts = Partial<Record<Breakpoint, Item[]>>;

export interface Dashboard {
  version: 1;
  layouts: Layouts;
  /** Entities the person has seen offered; others are marked new in the catalog. */
  known: string[];
}

/** An entity the dashboard may show: its plugin gives a size for its type. */
export interface Offer {
  entity: string;
  sizes: CardSizes;
}

const ItemSchema = z.object({
  entity: z.string(),
  x: z.number().int().min(0),
  y: z.number().int().min(0),
  w: z.number().int().min(1),
  h: z.number().int().min(1),
});

const DashboardSchema = z.object({
  version: z.literal(1),
  layouts: z.object({
    lg: z.array(ItemSchema).optional(),
    md: z.array(ItemSchema).optional(),
    sm: z.array(ItemSchema).optional(),
  }),
  known: z.array(z.string()),
});

/** A stored dashboard, or null when it does not parse or has another version. */
export function parseDashboard(raw: string | null): Dashboard | null {
  if (raw === null) return null;
  try {
    const parsed = DashboardSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** The breakpoint for a main column `width` px wide. */
export function breakpointFor(width: number): Breakpoint {
  return BREAKPOINTS.find((bp) => width >= MIN_WIDTH[bp]) ?? "sm";
}

/** A size within the type's bounds and the breakpoint's columns. */
export function clampSize(
  w: number,
  h: number,
  sizes: CardSizes,
  columns: number,
): { w: number; h: number } {
  const clamp = (v: number, lo: number, hi: number) =>
    Math.max(lo, Math.min(hi, v));
  const maxW = Math.min(sizes.max[0], columns);
  return {
    w: clamp(w, Math.min(sizes.min[0], maxW), maxW),
    h: clamp(h, sizes.min[1], sizes.max[1]),
  };
}

const overlaps = (a: Item, b: { x: number; y: number; w: number; h: number }) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** The first free spot for a `w`×`h` card, row by row, left to right. */
function firstFree(
  items: Item[],
  w: number,
  h: number,
  columns: number,
): { x: number; y: number } {
  const width = Math.min(w, columns);
  for (let y = 0; ; y++) {
    for (let x = 0; x + width <= columns; x++) {
      if (!items.some((it) => overlaps(it, { x, y, w: width, h })))
        return { x, y };
    }
  }
}

/** Places `entity` at the first free spot. */
export function addItem(
  items: Item[],
  entity: string,
  w: number,
  h: number,
  columns: number,
): Item[] {
  const at = firstFree(items, w, h, columns);
  return [...items, { entity, ...at, w: Math.min(w, columns), h }];
}

/** With no stored layout: every offered entity at its default size, in the hub's order. */
export function firstRun(offers: Offer[]): Dashboard {
  let lg: Item[] = [];
  for (const { entity, sizes } of offers) {
    const { w, h } = clampSize(
      sizes.default[0],
      sizes.default[1],
      sizes,
      COLUMNS.lg,
    );
    lg = addItem(lg, entity, w, h, COLUMNS.lg);
  }
  return { version: 1, layouts: { lg }, known: offers.map((o) => o.entity) };
}

/** The layout of `bp`: its own, or one made from the next wider breakpoint that has one. The
 * cards keep their reading order and flow left to right, row after row, with their widths
 * clamped to the columns. */
export function layoutFor(
  dashboard: Dashboard,
  bp: Breakpoint,
  offers: Offer[],
): Item[] {
  const own = dashboard.layouts[bp];
  if (own) return own;
  const wider = BREAKPOINTS.slice(0, BREAKPOINTS.indexOf(bp))
    .reverse()
    .find((b) => dashboard.layouts[b]);
  const source = wider ? (dashboard.layouts[wider] ?? []) : [];
  const sizes = new Map(offers.map((o) => [o.entity, o.sizes]));
  const reading = [...source].sort((a, b) => a.y - b.y || a.x - b.x);
  const columns = COLUMNS[bp];
  const items: Item[] = [];
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  for (const it of reading) {
    const bounds = sizes.get(it.entity);
    const { w, h } = bounds
      ? clampSize(it.w, it.h, bounds, columns)
      : { w: Math.min(it.w, columns), h: it.h };
    if (x + w > columns) {
      x = 0;
      y += rowHeight;
      rowHeight = 0;
    }
    items.push({ entity: it.entity, x, y, w, h });
    x += w;
    rowHeight = Math.max(rowHeight, h);
  }
  return items;
}

/** Offered entities the person has not seen yet. */
export function newEntities(
  dashboard: Dashboard,
  offers: Offer[],
): Set<string> {
  const known = new Set(dashboard.known);
  return new Set(offers.map((o) => o.entity).filter((e) => !known.has(e)));
}

/** Items whose entity is offered now (drawn), and the rest (kept, drawn only while editing). */
export function splitMissing(
  items: Item[],
  offers: Offer[],
): { present: Item[]; missing: Item[] } {
  const offered = new Set(offers.map((o) => o.entity));
  return {
    present: items.filter((it) => offered.has(it.entity)),
    missing: items.filter((it) => !offered.has(it.entity)),
  };
}
