// Where a card dragged in from the catalog lands (docs/ui.md §8.2): the cell under the
// pointer, and the grid's layout with the card there, pushing the others as a move would.
// Pure functions; the grid previews and commits the same layout.
import {
  cloneLayout,
  moveElement,
  verticalCompactor,
  type Layout,
  type LayoutItem,
} from "react-grid-layout";

/** The layout key of the card being dropped. */
export const DROP_ID = "__catalog-drop__";

export interface GridGeometry {
  /** The grid's left and top edges in viewport px. */
  left: number;
  top: number;
  width: number;
  cols: number;
  rowHeight: number;
  /** The gap between cells, px. */
  margin: number;
}

/** The cell where a `w`×`h` card centred on (`px`, `py`) starts, inside the columns. */
export function cellAt(
  g: GridGeometry,
  px: number,
  py: number,
  w: number,
  h: number,
): { x: number; y: number } {
  const stepX = (g.width - g.margin * (g.cols - 1)) / g.cols + g.margin;
  const stepY = g.rowHeight + g.margin;
  const x = Math.round((px - g.left - (w * stepX - g.margin) / 2) / stepX);
  const y = Math.round((py - g.top - (h * stepY - g.margin) / 2) / stepY);
  return { x: Math.max(0, Math.min(g.cols - w, x)), y: Math.max(0, y) };
}

/** `layout` with a `w`×`h` card moved in at (`x`, `y`) and compacted upwards. */
export function withDrop(
  layout: Layout,
  x: number,
  y: number,
  w: number,
  h: number,
  cols: number,
): Layout {
  // It enters below everything, so the move pushes the cards in its way down.
  const below = layout.reduce((b, l) => Math.max(b, l.y + l.h), 0);
  const drop: LayoutItem = { i: DROP_ID, x, y: below, w, h };
  const moved = moveElement(
    [...cloneLayout(layout), drop],
    drop,
    x,
    y,
    true,
    false,
    "vertical",
    cols,
  );
  return verticalCompactor.compact(moved, cols);
}
