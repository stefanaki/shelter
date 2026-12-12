import { kelvinTone } from "./tone";

/** A colour's name, as the SDK says it in each locale (`colour.<name>`). */
export type ColourName =
  | "red"
  | "orange"
  | "gold"
  | "green"
  | "cyan"
  | "blue"
  | "purple"
  | "pink"
  | "white";

export interface NamedColour {
  hex: string;
  name: ColourName;
}

/** The colours a light offers (D5): hues a bulb renders well and the dark scheme carries,
 * softer than a screen's primaries, each with its name. */
export const LIGHT_COLOURS: readonly NamedColour[] = [
  { hex: "#ff5a4e", name: "red" },
  { hex: "#ff9446", name: "orange" },
  { hex: "#ffc95a", name: "gold" },
  { hex: "#6fdc8c", name: "green" },
  { hex: "#4fd1e0", name: "cyan" },
  { hex: "#5b8cff", name: "blue" },
  { hex: "#a77bff", name: "purple" },
  { hex: "#ff78c0", name: "pink" },
];

const HEX = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;

/** Hue (0–360) and saturation (0–100) of a `#rrggbb` colour; null for anything else. */
function hueOf(hex: string): [hue: number, saturation: number] | null {
  const m = HEX.exec(hex);
  if (!m) return null;
  const [r, g, b] = m.slice(1, 4).map((h) => parseInt(h, 16) / 255) as [
    number,
    number,
    number,
  ];
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  return [(Math.round(h * 60) + 360) % 360, max === 0 ? 0 : (d / max) * 100];
}

const hueGap = (a: number, b: number) =>
  Math.min(Math.abs(a - b), 360 - Math.abs(a - b));

/** Whether a light that was given `a` and reports `b` shows the same colour: lights keep a
 * hue and a saturation, so the colour they report back is close to the one sent, not
 * equal. */
export function sameColour(a: string, b: string): boolean {
  const [x, y] = [hueOf(a), hueOf(b)];
  if (!x || !y) return a.toLowerCase() === b.toLowerCase();
  return hueGap(x[0], y[0]) <= 6 && Math.abs(x[1] - y[1]) <= 8;
}

const HUES: readonly [ColourName, number][] = [
  ["red", 0],
  ["orange", 28],
  ["gold", 45],
  ["green", 125],
  ["cyan", 185],
  ["blue", 222],
  ["purple", 265],
  ["pink", 325],
];

/** The name of the hue nearest to a colour's, or white for a pale one; null for what is not
 * `#rrggbb`. */
export function colourName(hex: string): ColourName | null {
  const hs = hueOf(hex);
  if (!hs) return null;
  const [hue, saturation] = hs;
  if (saturation < 15) return "white";
  let best: ColourName = "red";
  let gap = Infinity;
  for (const [name, at] of HUES) {
    const g = hueGap(hue, at);
    if (g < gap) [best, gap] = [name, g];
  }
  return best;
}

/** The colours of white light from `min` to `max` kelvin, warm to cool, as CSS colours: a
 * white slider's track. */
export function kelvinGradient(min: number, max: number, stops = 5): string[] {
  return Array.from({ length: stops }, (_, i) => {
    const { rgb } = kelvinTone(min + ((max - min) * i) / (stops - 1));
    return `rgb(${rgb.join(" ")})`;
  });
}
