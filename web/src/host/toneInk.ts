// The tone as it reads on a card (docs/ui.md U19): a toned card's border, icon and controls
// stand at 3:1, WCAG's least contrast for a control, on the theme's card in each scheme.

/** The theme's `--card` in each scheme; theme.test.ts holds them equal. */
export const CARDS = { dark: [17, 17, 19], light: [255, 255, 255] } as const;

const CONTRAST = 3;
const STEPS = 100;

const linear = (c: number) =>
  c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
const luminance = (rgb: readonly number[]) => {
  const [r = 0, g = 0, b = 0] = rgb.map((c) => linear(c / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: number, b: number) =>
  (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/** The tone moved toward white (dark) or black (light) until it stands at 3:1 on the
 * scheme's card. A tone that already does is itself. */
export function toneInk(
  rgb: readonly [number, number, number],
  scheme: keyof typeof CARDS,
): [number, number, number] {
  const card = luminance(CARDS[scheme]);
  const toward = scheme === "dark" ? 255 : 0;
  for (let step = 0; ; step++) {
    const [r, g, b] = rgb.map((c) =>
      Math.round(c + ((toward - c) * step) / STEPS),
    ) as [number, number, number];
    if (step >= STEPS || contrast(luminance([r, g, b]), card) >= CONTRAST)
      return [r, g, b];
  }
}
