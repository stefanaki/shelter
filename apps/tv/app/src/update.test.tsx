import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { buildScripts, newBuildAvailable, useReloadOnNewBuild } from "./update";

const page = (script: string) =>
  `<!doctype html><html><head><script type="module" src="/tv/assets/polyfills-P1.js"></script>` +
  `<script type="module" src="${script}"></script></head><body></body></html>`;

beforeEach(() => {
  document.head.innerHTML =
    '<script type="module" src="/tv/assets/polyfills-P1.js"></script>' +
    '<script type="module" src="/tv/assets/index-OLD.js"></script>';
});
afterEach(() => {
  document.head.innerHTML = "";
});

const serve = (html: string) =>
  (() => Promise.resolve(new Response(html))) as typeof fetch;

test("compares the hashed scripts of the running page with the served one", async () => {
  expect(buildScripts(document)).toEqual([
    "/tv/assets/index-OLD.js",
    "/tv/assets/polyfills-P1.js",
  ]);
  expect(await newBuildAvailable(serve(page("/tv/assets/index-OLD.js")))).toBe(
    false,
  );
  expect(await newBuildAvailable(serve(page("/tv/assets/index-NEW.js")))).toBe(
    true,
  );
  expect(await newBuildAvailable(serve("<html>oops</html>"))).toBe(false);
});

test("the dev server (no hashed scripts) never reloads", async () => {
  document.head.innerHTML =
    '<script type="module" src="/src/main.tsx"></script>';
  expect(await newBuildAvailable(serve(page("/tv/assets/index-NEW.js")))).toBe(
    false,
  );
});

test("a new build found while something plays reloads once the screen is idle", async () => {
  const reload = vi.fn();
  const check = vi.fn(() => Promise.resolve(true));
  const { rerender } = renderHook(
    ({ online, idle }) => useReloadOnNewBuild(online, idle, reload, check),
    {
      initialProps: { online: false, idle: false },
    },
  );
  expect(check).not.toHaveBeenCalled(); // offline: nothing to ask

  rerender({ online: true, idle: false });
  await vi.waitFor(() => expect(check).toHaveBeenCalledTimes(1));
  expect(reload).not.toHaveBeenCalled();

  rerender({ online: true, idle: true });
  expect(reload).toHaveBeenCalledTimes(1);
  expect(check).toHaveBeenCalledTimes(1);
});
