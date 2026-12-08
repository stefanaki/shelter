import { fakeScreen } from "@shelter/sdk/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { followThemeColor } from "./themeColor";

const LIGHT = "(prefers-color-scheme: light)";

function tag() {
  document.head.innerHTML = '<meta name="theme-color" content="#000000">';
  return () =>
    document.querySelector('meta[name="theme-color"]')?.getAttribute("content");
}

afterEach(() => {
  vi.restoreAllMocks();
  document.documentElement.style.removeProperty("--sidebar");
  document.head.innerHTML = "";
});

describe("the theme colour", () => {
  it("gives the tag the sidebar token", () => {
    fakeScreen(() => false);
    const content = tag();
    document.documentElement.style.setProperty("--sidebar", "rgb(251 251 252)");
    followThemeColor();
    expect(content()).toBe("rgb(251 251 252)");
  });

  it("follows the scheme when it changes, until stopped", () => {
    const media = fakeScreen(() => false);
    const content = tag();
    document.documentElement.style.setProperty("--sidebar", "rgb(12 12 14)");
    const stop = followThemeColor();
    document.documentElement.style.setProperty("--sidebar", "rgb(251 251 252)");
    media.change((query) => query === LIGHT);
    expect(content()).toBe("rgb(251 251 252)");
    stop();
    expect(media.listeners).toBe(0);
  });

  it("leaves the tag when the token is missing", () => {
    fakeScreen(() => false);
    const content = tag();
    followThemeColor();
    expect(content()).toBe("#000000");
  });
});
