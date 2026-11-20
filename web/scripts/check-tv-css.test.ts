// @vitest-environment node
import postcss from "postcss";
import tailwind from "tailwindcss";
import { describe, expect, it } from "vitest";
import preset from "../sdk/tailwind";
import { cssProblems } from "./check-tv-css.mjs";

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
    const config = { presets: [preset], content: [{ raw: html, extension: "html" }] };
    const out = await postcss([tailwind(config)]).process("@tailwind base;@tailwind components;@tailwind utilities;", {
      from: undefined,
    });
    expect(out.css).toContain(".bg-primary\\/50");
    expect(cssProblems(out.css)).toEqual([]);
  });
});
