// A live spectrum (docs/ui.md §6): bars from the frames of a plugin topic, each a `bands`
// list of levels 0–255 from low to high. Frames come about 30 times a second, so the canvas
// is drawn outside React: eased between frames, with peaks that fall slowly, and left still
// once it settles. Where the width cannot hold a bar per band, neighbours share a bar, at
// their loudest; `fill` takes the height the parent leaves. The bars take the `on` colour,
// which a toned card sets to its tone. Paused, it watches nothing and its bars rest in place.
import { cn, useTopic, type ChannelMessage } from "@shelter/sdk";
import { useEffect, useRef } from "react";

/** Per second: a bar covers most of the way to a new frame in about 100 ms. */
const EASE = 22;
/** A peak falls this share of the height per second. */
const FALL = 0.45;
/** The loudest bar's share of the height; the rest is room for its peak. */
const TOP = 0.88;
const RECOLOUR_EVERY = 60;
/** Without a frame for this long the bars fall to rest. */
const STALE_MS = 250;
/** The narrowest bar and its gap, in CSS pixels; a bar of this width or more gets a wider gap. */
const MIN_BAR = 4;
const WIDE_BAR = 8;

interface Bars {
  target: number[];
  shown: number[];
  peaks: number[];
}

function levels(msg: ChannelMessage): number[] | null {
  const bands = (msg as { bands?: unknown }).bands;
  if (!Array.isArray(bands)) return null;
  return bands.map((v) =>
    typeof v === "number" ? Math.min(Math.max(v / 255, 0), 1) : 0,
  );
}

/** `levels` in `count` bars or fewer: each bar the loudest of the bands it covers. */
function grouped(levels: number[], count: number): number[] {
  const per = Math.ceil(levels.length / Math.max(1, count));
  if (per <= 1) return levels;
  const out: number[] = [];
  for (let i = 0; i < levels.length; i += per)
    out.push(Math.max(...levels.slice(i, i + per)));
  return out;
}

/** A theme token, a whole colour, as a canvas colour. */
function token(el: Element, name: string): string {
  return getComputedStyle(el).getPropertyValue(name).trim() || "#888";
}

export interface SpectrumProps {
  channel: string;
  topic: string;
  label: string;
  /** Take the height the parent leaves. */
  fill?: boolean;
  /** Watch nothing: the bars fall to rest and keep their place. */
  paused?: boolean;
}

export function Spectrum({
  channel,
  topic,
  label,
  fill = false,
  paused = false,
}: SpectrumProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const bars = useRef<Bars>({ target: [], shown: [], peaks: [] });
  const wake = useRef<() => void>(() => undefined);
  const stale = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(stale.current), []);

  useTopic(channel, paused ? null : topic, (msg) => {
    const next = levels(msg);
    if (!next) return;
    const b = bars.current;
    if (next.length !== b.shown.length) {
      b.shown = next.map(() => 0);
      b.peaks = next.map(() => 0);
    }
    b.target = next;
    wake.current();
    clearTimeout(stale.current);
    stale.current = setTimeout(() => {
      b.target = b.target.map(() => 0);
      wake.current();
    }, STALE_MS);
  });

  useEffect(() => {
    const el = canvas.current;
    const g = el?.getContext("2d");
    if (!el || !g) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let last = 0;
    let draws = 0;
    let bar = "#888";
    let peak = "#888";

    const draw = (now: number) => {
      // A run after a still spell reads the colours at once: the card's tone may have changed
      // meanwhile (played after a pause), and a stale one would show for a second.
      const starting = !last;
      const dt = last ? Math.min((now - last) / 1000, 0.1) : 1 / 60;
      last = now;
      const { target, shown, peaks } = bars.current;
      const k = still.matches ? 1 : 1 - Math.exp(-dt * EASE);
      let moving = false;
      for (let i = 0; i < shown.length; i++) {
        const gap = (target[i] ?? 0) - (shown[i] ?? 0);
        const v = (shown[i] ?? 0) + gap * k;
        shown[i] = v;
        if (Math.abs(gap) > 0.002) moving = true;
        const p = peaks[i] ?? 0;
        if (v >= p) peaks[i] = v;
        else {
          peaks[i] = Math.max(v, p - dt * FALL);
          moving = true;
        }
      }

      const ratio = window.devicePixelRatio || 1;
      const w = Math.max(1, Math.round(el.clientWidth * ratio));
      const h = Math.max(1, Math.round(el.clientHeight * ratio));
      if (el.width !== w || el.height !== h) {
        el.width = w;
        el.height = h;
      }
      if (starting || draws++ % RECOLOUR_EVERY === 0) {
        bar = token(el, "--on");
        peak = token(el, "--foreground");
      }
      g.clearRect(0, 0, w, h);
      const most = Math.floor(el.clientWidth / MIN_BAR);
      // Before the first frame (a card that opens paused): a row at rest.
      const rest = shown.length
        ? null
        : Array<number>(
            Math.max(1, Math.floor(el.clientWidth / (WIDE_BAR + 2))),
          ).fill(0);
      const levels = rest ?? grouped(shown, most);
      const tops = rest ?? grouped(peaks, most);
      const n = levels.length;
      if (n > 0) {
        const wide = el.clientWidth / n >= WIDE_BAR;
        const space = Math.max(1, Math.round((wide ? 2 : 1) * ratio));
        const width = (w - space * (n - 1)) / n;
        g.globalAlpha = 1;
        g.fillStyle = bar;
        levels.forEach((v, i) => {
          const height = Math.max(ratio, v * h * TOP);
          g.fillRect(i * (width + space), h - height, width, height);
        });
        g.globalAlpha = 0.5;
        g.fillStyle = peak;
        tops.forEach((v, i) =>
          g.fillRect(
            i * (width + space),
            h - v * h * TOP - 2 * ratio,
            width,
            1.5 * ratio,
          ),
        );
      }

      if (moving) frame = window.requestAnimationFrame(draw);
      else {
        frame = 0;
        last = 0;
      }
    };

    wake.current = () => {
      if (!frame) frame = window.requestAnimationFrame(draw);
    };
    wake.current();
    // Still bars are drawn again at a new size (a resized card), not stretched.
    const resized = new ResizeObserver(() => wake.current());
    resized.observe(el);
    return () => {
      resized.disconnect();
      window.cancelAnimationFrame(frame);
      frame = 0;
      wake.current = () => undefined;
    };
  }, []);

  // In a box, so the canvas's own pixel size never feeds back into the layout.
  return (
    <div className={cn("relative w-full", fill ? "min-h-8 flex-1" : "h-8")}>
      <canvas
        ref={canvas}
        role="img"
        aria-label={label}
        className="absolute inset-0 block h-full w-full"
      />
    </div>
  );
}
