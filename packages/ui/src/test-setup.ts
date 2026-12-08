import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// Node-environment tests (build scripts) have no DOM to set up.
const dom = typeof window !== "undefined";

// jsdom lacks matchMedia and ResizeObserver; media queries and Recharts use them.
if (dom)
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

// jsdom lacks scrollIntoView; cmdk keeps the selected item in view with it.
if (dom) Element.prototype.scrollIntoView ??= () => undefined;
// jsdom lacks pointer capture; Radix Select calls it as it opens, and the Drawer as it is
// pressed.
if (dom) {
  Element.prototype.setPointerCapture ??= () => undefined;
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => undefined;
}

// jsdom does not implement media playback and logs each call.
if (dom) {
  HTMLMediaElement.prototype.play = () => Promise.resolve();
  HTMLMediaElement.prototype.pause = () => undefined;
  HTMLMediaElement.prototype.load = () => undefined;
}

afterEach(() => cleanup());
