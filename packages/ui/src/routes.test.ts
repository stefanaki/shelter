import { expect, test } from "vitest";
import { routeUrl } from "./routes";

test("a route's URL encodes each segment and adds its query", () => {
  expect(routeUrl("jellyfin", "image/a b/c", { w: 320 })).toBe(
    "/c/jellyfin/image/a%20b/c?w=320",
  );
  expect(routeUrl("news", "feed")).toBe("/c/news/feed");
});
