// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { appColors, serviceWorker, webManifest } from "./pwa.mjs";

const theme = readFileSync(
  join(
    import.meta.dirname,
    "..",
    "..",
    "..",
    "packages",
    "ui",
    "src",
    "theme.css",
  ),
  "utf8",
);

describe("the installable app", () => {
  it("takes the bars from the dark sidebar token and the splash from the dark background", () => {
    expect(appColors(theme)).toEqual({
      bars: "#0c0c0e",
      background: "#09090b",
    });
  });

  it("reads the tokens on the top-level :root only", () => {
    const css = `:root { --sidebar: rgb(1 2 3); --background: rgb(0 0 0); }
      [data-tone] { --sidebar: rgb(255 255 255); }
      @media (prefers-color-scheme: light) { :root { --sidebar: rgb(250 250 250); } }`;
    expect(appColors(css)).toEqual({ bars: "#010203", background: "#000000" });
  });

  it("refuses a theme whose token is not an rgb() colour", () => {
    expect(() =>
      appColors(":root { --sidebar: #fff; --background: rgb(0 0 0); }"),
    ).toThrow("--sidebar on :root is not rgb(r g b) (#fff)");
    expect(() => appColors(":root { --sidebar: rgb(0 0 0); }")).toThrow(
      "--background on :root is not rgb(r g b) (unset)",
    );
    expect(() =>
      appColors(":root { --sidebar: rgb(256 0 0); --background: rgb(0 0 0); }"),
    ).toThrow("not rgb(r g b)");
  });

  it("writes a standalone manifest in the dark colours, with a maskable icon", () => {
    const manifest = JSON.parse(webManifest(appColors(theme)));
    expect(manifest).toMatchObject({
      id: "/",
      start_url: "/",
      scope: "/",
      display: "standalone",
    });
    expect(manifest).toMatchObject({
      theme_color: "#0c0c0e",
      background_color: "#09090b",
    });
    expect(manifest.icons).toContainEqual(
      expect.objectContaining({ sizes: "512x512", purpose: "maskable" }),
    );
  });

  it("gives the worker the build's files and an id that changes with them", () => {
    const worker = serviceWorker(["/assets/b.js", "/"], "// body");
    expect(worker).toContain('const PRECACHE = ["/","/assets/b.js"];');
    expect(worker.endsWith("// body")).toBe(true);
    const id = (source: string) => /const BUILD = "(\w+)";/.exec(source)?.[1];
    expect(id(worker)).toBe(id(serviceWorker(["/", "/assets/b.js"], "")));
    expect(id(worker)).not.toBe(id(serviceWorker(["/", "/assets/c.js"], "")));
  });
});
