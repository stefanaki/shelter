/** A colour as 0–255 channels and how strongly it shows, 0–1 (1 when left out). */
export interface ColourTone {
  rgb: readonly [r: number, g: number, b: number];
  level?: number;
}

/** Something wrong: an alarm calls for help, a warning for a look. The theme draws each in
 * its own token, `destructive` and `warning`, on each scheme. */
export type Signal = "alarm" | "warning";

export interface SignalTone {
  signal: Signal;
  level?: number;
}

export type Tone = ColourTone | SignalTone;

const HEX = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;

const clamp = (n: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, n));
const channel = (n: number) => Math.round(clamp(n, 0, 255));

function tone(rgb: ColourTone["rgb"], level: number | undefined): ColourTone {
  return level === undefined ? { rgb } : { rgb, level: clamp(level, 0, 1) };
}

/** A `#rrggbb` colour's 0–255 channels; null for anything else. */
export function parseHex(hex: string): ColourTone["rgb"] | null {
  const m = HEX.exec(hex);
  if (!m) return null;
  const [r = 0, g = 0, b = 0] = m.slice(1, 4).map((h) => parseInt(h, 16));
  return [r, g, b];
}

/** A `#rrggbb` colour's tone; null for anything else. */
export function hexTone(hex: string, level?: number): ColourTone | null {
  const rgb = parseHex(hex);
  return rgb ? tone(rgb, level) : null;
}

/** A white light's colour from its temperature in kelvin (Tanner Helland's fit of the black
 * body curve, 1000–40000 K). */
export function kelvinTone(kelvin: number, level?: number): ColourTone {
  const t = clamp(kelvin, 1000, 40000) / 100;
  const r = t <= 66 ? 255 : 329.698727446 * (t - 60) ** -0.1332047592;
  const g =
    t <= 66
      ? 99.4708025861 * Math.log(t) - 161.1195681661
      : 288.1221695283 * (t - 60) ** -0.0755148492;
  const b =
    t >= 66
      ? 255
      : t <= 19
        ? 0
        : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  return tone([channel(r), channel(g), channel(b)], level);
}

/** An alarm's or a warning's tone, in the theme's colour for it. */
export function signalTone(signal: Signal, level?: number): SignalTone {
  return level === undefined
    ? { signal }
    : { signal, level: clamp(level, 0, 1) };
}

// The dark scheme's `on`: something drawing power reads as the colour of what is on.
const POWERED: ColourTone["rgb"] = [245, 181, 68];
// The level at no draw, and the watts from which a load shows at full strength (a kettle).
const IDLE_LEVEL = 0.3;
const FULL_WATTS = 2000;

/** A switched outlet that is on: a warm tone whose level grows with what it draws, on a log
 * scale so a lamp and a heater both read; full when the draw is not known. */
export function powerTone(watts?: number | null): ColourTone {
  if (watts == null) return { rgb: POWERED };
  const share = Math.log10(1 + Math.max(watts, 0)) / Math.log10(1 + FULL_WATTS);
  return tone(POWERED, IDLE_LEVEL + (1 - IDLE_LEVEL) * clamp(share, 0, 1));
}
