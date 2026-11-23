// Tones (docs/ui.md U19): the colour of what an entity is doing, and how strongly. A plugin
// gives one through `PluginUi.tone`; the card frame sets it and the theme draws it.
import type { EntityOut } from "./api.gen";
import { playerValue } from "./media/media";

/** A colour as 0–255 channels and how strongly it shows, 0–1 (1 when left out). */
export interface Tone {
  rgb: readonly [r: number, g: number, b: number];
  level?: number;
}

const HEX = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;
// A player's tone does not depend on what it plays, so every playing card looks alike.
const PLAYING: Tone["rgb"] = [167, 139, 250];
/** A paused player's level: its wash fades, its colour stays. */
const PAUSED = 0.4;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const channel = (n: number) => Math.round(clamp(n, 0, 255));

function tone(rgb: Tone["rgb"], level: number | undefined): Tone {
  return level === undefined ? { rgb } : { rgb, level: clamp(level, 0, 1) };
}

/** A `#rrggbb` colour's tone; null for anything else. */
export function hexTone(hex: string, level?: number): Tone | null {
  const m = HEX.exec(hex);
  if (!m) return null;
  const [r, g, b] = m.slice(1, 4).map((h) => parseInt(h, 16)) as [number, number, number];
  return tone([r, g, b], level);
}

/** A white light's colour from its temperature in kelvin (Tanner Helland's fit of the black
 * body curve, 1000–40000 K). */
export function kelvinTone(kelvin: number, level?: number): Tone {
  const t = clamp(kelvin, 1000, 40000) / 100;
  const r = t <= 66 ? 255 : 329.698727446 * (t - 60) ** -0.1332047592;
  const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * (t - 60) ** -0.0755148492;
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  return tone([channel(r), channel(g), channel(b)], level);
}

/** One fixed tone while a media player plays or loads, at PAUSED while it is paused, so its
 * card keeps its colour; null while it is idle or off, or not a player. */
export function playerTone(entity: EntityOut): Tone | null {
  const state = playerValue(entity)?.state;
  if (state === "playing" || state === "buffering") return { rgb: PLAYING };
  return state === "paused" ? { rgb: PLAYING, level: PAUSED } : null;
}
