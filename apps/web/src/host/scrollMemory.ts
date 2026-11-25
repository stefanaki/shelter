// The main column's scroll position per history entry (docs/ui.md §8.1): kept as the person
// scrolls, and put back once the view has drawn tall enough for it. A new entry starts at the
// top. The person scrolling first, or a view that never grows that tall, ends the wait.
import { useLayoutEffect, type RefObject } from "react";

const WAIT_MS = 3000;
const INPUT = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

/** `region` is the main column's `ScrollRegion`; `key` names the history entry. */
export function useScrollMemory(
  region: RefObject<HTMLElement | null>,
  key: string,
  positions: Map<string, number>,
): void {
  useLayoutEffect(() => {
    const root = region.current;
    const view = root?.querySelector<HTMLElement>(
      "[data-radix-scroll-area-viewport]",
    );
    if (!root || !view) return;
    const target = positions.get(key) ?? 0;
    let waiting = true;
    const grow = new ResizeObserver(() => restore());
    const timer = setTimeout(() => stop(), WAIT_MS);
    function stop() {
      waiting = false;
      grow.disconnect();
      clearTimeout(timer);
      for (const name of INPUT) root!.removeEventListener(name, stop);
    }
    function restore() {
      if (waiting && view!.scrollHeight - view!.clientHeight >= target) {
        view!.scrollTop = target;
        stop();
      }
    }
    // While it waits, the scroll events are the browser's, as the view changes height.
    const keep = () => {
      if (!waiting) positions.set(key, view.scrollTop);
    };
    view.addEventListener("scroll", keep, { passive: true });
    // On the region, not the viewport: dragging its scrollbar counts too.
    for (const name of INPUT)
      root.addEventListener(name, stop, { passive: true });
    restore();
    if (waiting && view.firstElementChild) grow.observe(view.firstElementChild);
    return () => {
      stop();
      view.removeEventListener("scroll", keep);
    };
  }, [region, key, positions]);
}
