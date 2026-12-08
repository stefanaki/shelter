import {
  cloneLayout,
  moveElement,
  verticalCompactor,
  type Layout,
  type LayoutItem,
} from "react-grid-layout";

export const DROP_ID = "__catalog-drop__";

interface GridGeometry {
  left: number;
  top: number;
  width: number;
  cols: number;
  rowHeight: number;
  margin: number;
}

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
