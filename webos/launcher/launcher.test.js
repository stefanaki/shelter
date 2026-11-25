// The launcher against a fetch double: which hub it opens, and the offline screen.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";

const source = readFileSync(join(import.meta.dirname, "launcher.js"), "utf8");

function launch(hubs, answers) {
  document.body.innerHTML =
    '<p id="status"></p><p id="detail"></p><p id="hint"></p>';
  document.body.className = "";
  const fetch = vi.fn((url) =>
    answers(url)
      ? Promise.resolve(new Response(null, { status: 200 }))
      : Promise.reject(new TypeError("down")),
  );
  vi.stubGlobal("fetch", fetch);
  const open = vi.fn();
  new Function(source)();
  window.startLauncher({ hubs, open });
  return { fetch, open };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

test("it opens the TV page of the first hub that answers", async () => {
  const { fetch, open } = launch(["http://a:8080", "http://b:8080"], (url) =>
    url.startsWith("http://b"),
  );

  await vi.waitFor(() =>
    expect(open).toHaveBeenCalledWith("http://b:8080/tv/"),
  );
  expect(fetch).toHaveBeenCalledWith(
    "http://a:8080/tv/",
    expect.objectContaining({ mode: "no-cors" }),
  );
});

test("with no hub up it shows the offline screen, and OK tries again at once", async () => {
  let up = false;
  const { open } = launch(["http://a:8080"], () => up);

  await vi.waitFor(() => expect(document.body.className).toBe("offline"));
  expect(document.getElementById("status").textContent).toBe("Hub offline");

  up = true;
  document.dispatchEvent(new KeyboardEvent("keydown", { keyCode: 13 }));

  await vi.waitFor(() =>
    expect(open).toHaveBeenCalledWith("http://a:8080/tv/"),
  );
});
