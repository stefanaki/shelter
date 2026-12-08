import { expect, test } from "vitest";
import { formatAgo } from "./i18n";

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
