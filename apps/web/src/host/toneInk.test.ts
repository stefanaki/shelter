import { expect, test } from "vitest";
import { toneInk } from "./toneInk";

test("a tone reads at 3:1 on each scheme's card, moved only as far as it must", () => {
  const contrast = (rgb: number[], card: number[]) => {
    const lin = (c: number) =>
      c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4;
    const lum = (x: number[]) => {
      const [r = 0, g = 0, b = 0] = x.map(lin);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const [a, b] = [lum(rgb), lum(card)];
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  };
  expect(toneInk([255, 254, 250], "light")).toEqual([148, 147, 145]);
  expect(toneInk([0, 0, 255], "dark")).toEqual([64, 64, 255]);
  expect(toneInk([16, 32, 48], "light")).toEqual([16, 32, 48]);
  expect(toneInk([255, 254, 250], "dark")).toEqual([255, 254, 250]);
  for (const rgb of [
    [255, 201, 77],
    [0, 64, 0],
    [128, 0, 255],
    [200, 200, 200],
  ] as const) {
    expect(
      contrast(toneInk(rgb, "light"), [255, 255, 255]),
    ).toBeGreaterThanOrEqual(3);
    expect(contrast(toneInk(rgb, "dark"), [17, 17, 19])).toBeGreaterThanOrEqual(
      3,
    );
  }
});
