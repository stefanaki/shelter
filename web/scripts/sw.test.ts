// @vitest-environment node
import { describe, expect, it } from "vitest";
import { serviceWorker } from "./pwa.mjs";

const ORIGIN = "https://hub.example";

type Listener = (event: unknown) => void;

/** The built worker run in a scope of its own; `answers` asks it for a path. */
function startWorker() {
  const listeners = new Map<string, Listener>();
  const scope = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, listener: Listener) =>
      listeners.set(type, listener),
  };
  new Function("self", "caches", "fetch", serviceWorker(["/"]))(
    scope,
    { match: () => Promise.resolve(undefined) },
    () => Promise.resolve(new Response()),
  );
  return {
    /** Whether the worker answers a GET of `path` itself. */
    answers(path: string, mode = "no-cors"): boolean {
      let answered = false;
      listeners.get("fetch")!({
        request: { method: "GET", url: ORIGIN + path, mode },
        respondWith: () => (answered = true),
      });
      return answered;
    },
  };
}

describe("the service worker", () => {
  it("leaves the hub's API and a connection's routes to the network", () => {
    const worker = startWorker();
    expect(worker.answers("/api/pair")).toBe(false);
    expect(worker.answers("/c/webcam/mjpeg")).toBe(false);
    expect(worker.answers("/c/jellyfin/image/a.jpg")).toBe(false);
  });

  it("answers the build's files and the page", () => {
    const worker = startWorker();
    expect(worker.answers("/assets/index.js")).toBe(true);
    expect(worker.answers("/", "navigate")).toBe(true);
  });
});
