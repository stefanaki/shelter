// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import postcss from "postcss";
import tailwind from "tailwindcss";
import { describe, expect, it } from "vitest";
import preset from "../sdk/tailwind";
import { cssProblems } from "./check-tv-css.mjs";

async function tailwindOutput(html: string): Promise<string> {
  const config = { presets: [preset], content: [{ raw: html, extension: "html" }] };
  const out = await postcss([tailwind(config)]).process("@tailwind base;@tailwind components;@tailwind utilities;", {
    from: undefined,
  });
  return out.css;
}

describe("the TV CSS check", () => {
  it.each([
    ["@layer", "@layer base { a { color: red } }"],
    ["@container", "@container (min-width: 10rem) { a { color: red } }"],
    [":has()", ".card:has(input) { color: red }"],
    [":where()", ".stack:where(.x) { color: red }"],
    [":is()", ".stack > :is(p, ul) { color: red }"],
    ["color-mix()", "a { color: color-mix(in srgb, red 50%, transparent) }"],
    ["oklch()", "a { color: oklch(0.5 0.1 200) }"],
    ["lab()", "a { color: lab(50% 40 59) }"],
    ["translate", "a { translate: 10px 0 }"],
    ["scale", "a { scale: 1.04 }"],
    ["rotate", "a { rotate: 45deg }"],
    ["aspect-ratio", "a { aspect-ratio: 16 / 9 }"],
    ["dvh", "a { height: 100dvh }"],
    ["svh", "a { min-height: 100svh }"],
    ["lvh", "a { max-height: 50lvh }"],
  ])("refuses %s", (_, css) => {
    expect(cssProblems(css)).toHaveLength(1);
  });

  it("allows :where() in an element reset", () => {
    expect(cssProblems('[hidden]:where(:not([hidden="until-found"])) { display: none }')).toEqual([]);
  });

  it("passes Tailwind 3 output of the preset", async () => {
    const html = `<div class="flex gap-4 rounded-lg bg-primary/50 text-muted-foreground ring-2 ring-ring
      ring-offset-2 ring-offset-background translate-x-1/2 scale-105 animate-in fade-in-0 zoom-in-95
      data-[state=open]:bg-accent shadow-sm transition-colors focus-visible:outline-none"></div>`;
    const css = await tailwindOutput(html);
    expect(css).toContain(".bg-primary\\/50");
    expect(cssProblems(css)).toEqual([]);
  });

  it("passes the preset's own utilities, which read the theme's properties", async () => {
    const html = `<div class="shadow-popover bg-on text-on-foreground bg-offline font-sans font-mono"></div>`;
    const css = (await tailwindOutput(html)).replace(/\s+/g, " ");
    expect(css).toMatch(/\.shadow-popover \{ --tw-shadow: var\(--shadow-popover\);/);
    expect(css).toContain(".font-mono { font-family: var(--font-mono); }");
    expect(css).toContain("background-color: rgb(var(--on) / var(--tw-bg-opacity, 1))");
    expect(cssProblems(css)).toEqual([]);
  });

  it("passes the theme's sheet", () => {
    const path = join(import.meta.dirname, "..", "sdk", "src", "theme.css");
    expect(cssProblems(readFileSync(path, "utf8"), path)).toEqual([]);
  });
});
