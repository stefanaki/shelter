import { expect, test } from "vitest";
import { href, parseRoute, type Route } from "./router";

test("routes round-trip through the hash", () => {
  expect(parseRoute("#/approve/123456")).toEqual({
    name: "approve",
    code: "123456",
  });
  expect(parseRoute("")).toEqual({ name: "home" });
  expect(parseRoute(href({ name: "settings" }))).toEqual({ name: "settings" });
  expect(parseRoute(href({ name: "settings", tab: "pairing" }))).toEqual({
    name: "settings",
    tab: "pairing",
  });
  expect(parseRoute(href({ name: "chat" }))).toEqual({ name: "chat" });
  expect(parseRoute(href({ name: "system" }))).toEqual({ name: "system" });
  expect(parseRoute("#/system/more")).toEqual({ name: "missing" });
  expect(parseRoute(href({ name: "chat", conversation: "a/b" }))).toEqual({
    name: "chat",
    conversation: "a/b",
  });
});

test("an unknown settings tab opens the first one", () => {
  expect(parseRoute("#/settings/nope")).toEqual({ name: "settings" });
});

test("a hash no route matches is missing, not home", () => {
  expect(parseRoute("#/")).toEqual({ name: "home" });
  expect(parseRoute("#/assistant")).toEqual({ name: "missing" });
  expect(href({ name: "missing" })).toBe("#/");
});

test("a plugin page keeps its own path", () => {
  const route: Route = {
    name: "page",
    id: "automation.automations",
    path: ["scene", "movie night"],
  };
  expect(href(route)).toBe("#/page/automation.automations/scene/movie%20night");
  expect(parseRoute(href(route))).toEqual(route);
});
