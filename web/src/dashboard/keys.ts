// Arranging the dashboard from the keyboard (docs/ui.md §8.2): on a focused card in edit
// mode an arrow key moves it one cell, Shift and an arrow key resize it within its bounds.
// The other cards make room as for a drag.
import {
  cloneLayout,
  moveElement,
  verticalCompactor,
  type Layout,
} from "react-grid-layout";

const STEP: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

const clamp = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, v));

/** `layout` after `key` on the card `id`, or null when the key is not an arrow or the card
 * cannot go further. */
export function arrangeByKey(
  layout: Layout,
  id: string,
  key: string,
  shift: boolean,
  cols: number,
): Layout | null {
  const step = STEP[key];
  const items = cloneLayout(layout);
  const l = items.find((it) => it.i === id);
  if (!step || !l) return null;
  const [dx, dy] = step;
  if (shift) {
    const w = clamp(
      l.w + dx,
      l.minW ?? 1,
      Math.min(l.maxW ?? cols, cols - l.x),
    );
    const h = clamp(l.h + dy, l.minH ?? 1, l.maxH ?? Infinity);
    if (w === l.w && h === l.h) return null;
    l.w = w;
    l.h = h;
    // Compaction pushes the cards the larger one now overlaps down.
    return verticalCompactor.compact(items, cols);
  }
  const x = clamp(l.x + dx, 0, cols - l.w);
  if (dy === 0) return x === l.x ? null : moved(layout, id, x, l.y, cols);
  // Gravity pulls a card moved one row back where it was; go further until it passes the
  // card in its way.
  const bottom = layout.reduce((b, it) => Math.max(b, it.y + it.h), 0);
  for (let y = l.y + dy; y >= 0 && y <= bottom; y += dy) {
    const next = moved(layout, id, x, y, cols);
    const card = next.find((it) => it.i === id)!;
    if (card.x !== l.x || card.y !== l.y) return next;
  }
  return null;
}

function moved(
  layout: Layout,
  id: string,
  x: number,
  y: number,
  cols: number,
): Layout {
  const items = cloneLayout(layout);
  const l = items.find((it) => it.i === id)!;
  return verticalCompactor.compact(
    moveElement(items, l, x, y, true, false, "vertical", cols),
    cols,
  );
}
