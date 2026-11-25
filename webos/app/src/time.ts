// Times on the screen: a position in a film, and how dark the clock is at night.

/** Seconds as `m:ss`, or `h:mm:ss` from an hour. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/**
 * How much to darken the idle screen (0 = not at all, 0.7 = a lot): ramps down after
 * 22:00, darkest from 23:30 to 06:00, back to normal by 07:00.
 */
export function nightDim(d: Date): number {
  const h = d.getHours() + d.getMinutes() / 60;
  const MAX = 0.7;
  if (h >= 23.5 || h < 6) return MAX;
  if (h >= 22) return round((MAX * (h - 22)) / 1.5);
  if (h < 7) return round(MAX * (7 - h));
  return 0;
}

const round = (n: number) => Math.round(n * 100) / 100;
