import { expect, test } from "vitest";
import { sameValue } from "./sameValue";

test("objects are alike whatever the order of their keys, nested too", () => {
  expect(
    sameValue({ a: 1, b: { c: [1, 2] } }, { b: { c: [1, 2] }, a: 1 }),
  ).toBe(true);
  expect(sameValue({ a: 1 }, { a: 1, b: 2 })).toBe(false);
  expect(sameValue({ a: { c: 1 } }, { a: { c: 2 } })).toBe(false);
});

test("arrays are alike item by item, in order", () => {
  expect(sameValue([1, 2], [1, 2])).toBe(true);
  expect(sameValue([1, 2], [2, 1])).toBe(false);
  expect(sameValue([1, 2], [1, 2, 3])).toBe(false);
  expect(sameValue([], {})).toBe(false);
});

test("null is like null alone, and a value is like itself", () => {
  expect(sameValue(null, null)).toBe(true);
  expect(sameValue(null, {})).toBe(false);
  expect(sameValue({}, null)).toBe(false);
  expect(sameValue(undefined, null)).toBe(false);
  expect(sameValue("on", "on")).toBe(true);
  expect(sameValue(1, "1")).toBe(false);
});
