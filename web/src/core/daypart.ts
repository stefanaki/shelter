// The part of the day on `<html data-daypart>` (docs/ui.md §4). A flavour may draw its
// backdrop from it; the shell's code never reads it.

export type Daypart = "morning" | "day" | "dusk" | "night";

/** Each part's first hour, in order. */
const STARTS: readonly [number, Daypart][] = [
  [6, "morning"],
  [10, "day"],
  [17, "dusk"],
  [20, "night"],
];

const MINUTE = 60_000;

/** The part of the day `d` falls in, by its local time. */
export function daypartOf(d: Date): Daypart {
  const hour = d.getHours();
  let part: Daypart = "night";
  for (const [start, name] of STARTS) if (hour >= start) part = name;
  return part;
}

/** Sets `root`'s `data-daypart` now and each minute after; the returned function stops it. */
export function followDaypart(root: HTMLElement, now: () => Date = () => new Date()): () => void {
  const mark = () => root.setAttribute("data-daypart", daypartOf(now()));
  mark();
  const timer = setInterval(mark, MINUTE);
  return () => clearInterval(timer);
}
