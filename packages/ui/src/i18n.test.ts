import { expect, test } from "vitest";
import { formatAge, formatAgo } from "./i18n";

const NOW = Date.UTC(2026, 11, 1, 12, 0, 0);
const at = (secondsBefore: number) => NOW / 1000 - secondsBefore;

test("says how long ago a time was, in the UI language", () => {
  expect(
    [20, 5 * 60, 3 * 3600, 26 * 3600, 9 * 86400].map((s) =>
      formatAgo(at(s), "en", NOW),
    ),
  ).toEqual([
    "just now",
    "5 minutes ago",
    "3 hours ago",
    "yesterday",
    "9 days ago",
  ]);
  expect(formatAgo(at(20), "el", NOW)).toBe("μόλις τώρα");
  expect(formatAgo(at(5 * 60), "el", NOW)).toBe("πριν από 5 λεπτά");
});

test("never says a time is ahead: a device's fast clock reads just now", () => {
  expect(formatAgo(at(-33 * 86400), "en", NOW)).toBe("just now");
  expect(formatAgo(at(-90), "el", NOW)).toBe("μόλις τώρα");
});

test("says an age short, in the UI language, never ahead", () => {
  expect(
    [20, 5 * 60, 3 * 3600 + 59 * 60, 2 * 86400 + 5, -33 * 86400].map((s) =>
      formatAge(at(s), "en", NOW),
    ),
  ).toEqual(["now", "5 min", "3 h", "2 d", "now"]);
  expect(
    [20, 5 * 60, 3 * 3600, 2 * 86400].map((s) => formatAge(at(s), "el", NOW)),
  ).toEqual(["τώρα", "5 λεπ.", "3 ώρ.", "2 ημ."]);
});
