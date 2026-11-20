import { expect, test } from "vitest";
import { nightDim } from "./night";

const at = (h: number, m = 0) => new Date(2026, 10, 16, h, m);

test("night dimming ramps in the evening and out in the morning", () => {
  expect(nightDim(at(12))).toBe(0);
  expect(nightDim(at(21, 59))).toBe(0);
  expect(nightDim(at(22, 45))).toBeCloseTo(0.35, 2);
  expect(nightDim(at(2))).toBe(0.7);
  expect(nightDim(at(6, 30))).toBeCloseTo(0.35, 2);
  expect(nightDim(at(7))).toBe(0);
});
