import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useHub } from "../core/hub";
import { buildScripts, newBuildAvailable, useReloadOnNewBuild } from "./update";

const page = (script: string) =>
  `<!doctype html><html><head><script type="module" src="/assets/polyfills-P1.js"></script>` +
  `<script type="module" src="${script}"></script></head><body></body></html>`;

beforeEach(() => {
  document.head.innerHTML =
    '<script type="module" src="/assets/polyfills-P1.js"></script>' +
    '<script type="module" src="/assets/tv-OLD.js"></script>';
});
afterEach(() => {
  document.head.innerHTML = "";
  useHub.getState().setStatus("connecting");
});

const serve = (html: string) => (() => Promise.resolve(new Response(html))) as typeof fetch;

test("compares the hashed scripts of the running page with the served one", async () => {
  expect(buildScripts(document)).toEqual(["/assets/polyfills-P1.js", "/assets/tv-OLD.js"]);
  expect(await newBuildAvailable(serve(page("/assets/tv-OLD.js")))).toBe(false);
  expect(await newBuildAvailable(serve(page("/assets/tv-NEW.js")))).toBe(true);
  expect(await newBuildAvailable(serve("<html>oops</html>"))).toBe(false);
});

test("the dev server (no hashed scripts) never reloads", async () => {
  document.head.innerHTML = '<script type="module" src="/src/tv/main.tsx"></script>';
  expect(await newBuildAvailable(serve(page("/assets/tv-NEW.js")))).toBe(false);
});

test("a new build found while in control mode reloads once back in idle", async () => {
  const reload = vi.fn();
  const check = () => Promise.resolve(true);
  const { rerender } = renderHook(({ idle }) => useReloadOnNewBuild(idle, reload, check), {
    initialProps: { idle: false },
  });
  await act(async () => useHub.getState().setStatus("online"));
  expect(reload).not.toHaveBeenCalled();
  rerender({ idle: true });
  expect(reload).toHaveBeenCalledTimes(1);
});
