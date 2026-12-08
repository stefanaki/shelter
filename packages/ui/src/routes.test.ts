import { expect, test } from "vitest";
import { routeUrl } from "./routes";

test("a route's URL encodes each segment and adds its query", () => {
  expect(routeUrl("jellyfin", "image/a b/c", { w: 320 })).toBe(
    "/c/jellyfin/image/a%20b/c?w=320",
  );
  expect(routeUrl("news", "feed")).toBe("/c/news/feed");
  expect(routeUrl("news", "/feed")).toBe("/c/news/feed");
});

test("routeUrl refuses climbing segments and invalid connection ids", () => {
  expect(() => routeUrl("news", "../secret")).toThrow();
  expect(() => routeUrl("news", "a/./b")).toThrow();
  expect(() => routeUrl("../other", "feed")).toThrow();
});
