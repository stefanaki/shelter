// @vitest-environment node
import { describe, expect, it } from "vitest";
import { ALLOWED_CSS, stylingProblems, THEME } from "./check-styling.mjs";

const none = () => "";

describe("the styling check", () => {
  it("allows the Tailwind entry, the preset, the dashboard grid's sheet and the TV app's sheet", () => {
    expect(ALLOWED_CSS).toEqual([
      "web/src/styles/app.css",
      "web/sdk/src/tailwind.css",
      "web/src/dashboard/grid.css",
      "webos/app/src/app.css",
    ]);
    expect(stylingProblems(ALLOWED_CSS, none)).toEqual([]);
  });

  it("passes the theme when it sets only custom properties", () => {
    const text = () => ":root { --background: rgb(9 9 11); }\n[data-tone] { --tone-ink: rgb(var(--tone)); }\n";
    expect(stylingProblems([THEME], text)).toEqual([]);
  });

  it("refuses a theme that sets color, by line", () => {
    const text = () => ":root {\n  --foreground: rgb(244 244 245);\n  color: white;\n}\n";
    expect(stylingProblems([THEME], text)).toEqual([`${THEME}:3: sets color; the theme sets custom properties only`]);
  });

  it("passes the light scheme's media query in the theme", () => {
    const text = () => ":root { --background: rgb(9 9 11); }\n@media (prefers-color-scheme: light) {\n  :root { --background: rgb(247 247 248); }\n}\n";
    expect(stylingProblems([THEME], text)).toEqual([]);
  });

  it("refuses another media query in the theme", () => {
    const text = () => ":root { --radius: 1rem; }\n@media (min-width: 48rem) {\n  :root { --radius: 2rem; }\n}\n";
    expect(stylingProblems([THEME], text)).toEqual([`${THEME}:2: @media; the theme sets custom properties only`]);
  });

  it("refuses an at-rule in the theme", () => {
    const text = () => '@import "extra.css";\n:root { --radius: 1rem; }\n';
    expect(stylingProblems([THEME], text)).toEqual([`${THEME}:1: @import; the theme sets custom properties only`]);
  });

  it.each(["web/sdk/src/flavors/dusk/flavor.css", "web/sdk/src/theme-light.css"])("refuses the stylesheet %s beside the theme", (path) => {
    expect(stylingProblems([path], none)).toEqual([`${path}: a stylesheet; styling lives in the SDK and the Tailwind entry`]);
  });

  it.each(["plugins/tapo/ui/src/card.module.css", "web/src/styles/mobile.css", "web/sdk/src/look.scss"])("refuses the stylesheet %s", (path) => {
    expect(stylingProblems([path], none)).toEqual([`${path}: a stylesheet; styling lives in the SDK and the Tailwind entry`]);
  });

  it("refuses an <svg> in TSX, by line", () => {
    const text = () => 'import { X } from "@phosphor-icons/react";\nexport const Dot = () => <svg viewBox="0 0 2 2" />;\n';
    expect(stylingProblems(["web/sdk/src/ui/Dot.tsx"], text)).toEqual(["web/sdk/src/ui/Dot.tsx:2: an <svg>; icons come from Phosphor"]);
  });

  // LIB stands for the package, so this file does not hold the imports it tests.
  it.each([
    'import { House } from "LIB";',
    "import type { LucideIcon } from 'LIB';",
    'import { DynamicIcon } from "LIB/dynamic";',
    'export { X } from "LIB";',
    '} from "LIB";',
    'const icons = await import("LIB");',
  ])("refuses a lucide-react import: %s", (line) => {
    const text = () => `// The plugin's icon.\n${line.replace("LIB", "lucide-react")}\n`;
    for (const path of ["plugins/tapo/ui/src/index.tsx", "web/src/core/icons.ts"]) {
      expect(stylingProblems([path], text)).toEqual([`${path}:2: lucide-react; icons come from Phosphor`]);
    }
  });

  it("allows a Phosphor import", () => {
    const text = () => 'import { House } from "@phosphor-icons/react";\n';
    expect(stylingProblems(["plugins/tapo/ui/src/index.tsx"], text)).toEqual([]);
  });

  it("leaves SVG in a fixture or a module that is not TSX", () => {
    const text = () => "const art = `<svg/>`;";
    expect(stylingProblems(["web/e2e/spotify.ts", "web/sdk/src/ui/qr.ts"], text)).toEqual([]);
  });
});
