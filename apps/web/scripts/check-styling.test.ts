// @vitest-environment node
import { describe, expect, it } from "vitest";
import { ALLOWED_CSS, stylingProblems, THEME } from "./check-styling.ts";

const none = () => "";

describe("the styling check", () => {
  it("allows the Tailwind entry, the preset, the dashboard grid's and GraphView's sheets and the TV app's sheet", () => {
    expect(ALLOWED_CSS).toEqual([
      "apps/web/src/styles/app.css",
      "packages/ui/src/tailwind.css",
      "apps/web/src/dashboard/grid.css",
      "packages/ui/src/components/shelter/graph.css",
      "apps/tv/app/src/app.css",
    ]);
    expect(stylingProblems(ALLOWED_CSS, none)).toEqual([]);
  });

  it("passes the theme when it sets only custom properties", () => {
    const text = () =>
      ":root { --background: rgb(9 9 11); }\n[data-tone] { --tone-ink: rgb(var(--tone)); }\n";
    expect(stylingProblems([THEME], text)).toEqual([]);
  });

  it("refuses a theme that sets color, by line", () => {
    const text = () =>
      ":root {\n  --foreground: rgb(244 244 245);\n  color: white;\n}\n";
    expect(stylingProblems([THEME], text)).toEqual([
      `${THEME}:3: sets color; the theme sets custom properties only`,
    ]);
  });

  it("passes the light scheme's media query in the theme", () => {
    const text = () =>
      ":root { --background: rgb(9 9 11); }\n@media (prefers-color-scheme: light) {\n  :root { --background: rgb(247 247 248); }\n}\n";
    expect(stylingProblems([THEME], text)).toEqual([]);
  });

  it("refuses another media query in the theme", () => {
    const text = () =>
      ":root { --radius: 1rem; }\n@media (min-width: 48rem) {\n  :root { --radius: 2rem; }\n}\n";
    expect(stylingProblems([THEME], text)).toEqual([
      `${THEME}:2: @media; the theme sets custom properties only`,
    ]);
  });

  it("refuses an at-rule in the theme", () => {
    const text = () => '@import "extra.css";\n:root { --radius: 1rem; }\n';
    expect(stylingProblems([THEME], text)).toEqual([
      `${THEME}:1: @import; the theme sets custom properties only`,
    ]);
  });

  it.each([
    "packages/ui/src/flavors/dusk/flavor.css",
    "packages/ui/src/theme-light.css",
  ])("refuses the stylesheet %s beside the theme", (path) => {
    expect(stylingProblems([path], none)).toEqual([
      `${path}: a stylesheet; styling lives in the SDK, the Tailwind entry and plugin UIs`,
    ]);
  });

  it.each([
    "plugins/news/ui/src/Row.module.css",
    "plugins/news/ui/src/parts/look.css",
    "packages/media/ui/src/Screen.module.css",
  ])("allows the plugin UI's stylesheet %s", (path) => {
    expect(stylingProblems([path], none)).toEqual([]);
  });

  it("passes a plugin sheet of its own classes, on the theme's properties, in rem", () => {
    const text = () =>
      ".thumb { object-fit: cover; color: var(--muted-foreground); }\n.row:hover .thumb, .row > .meta { margin: 0.5rem; }\n" +
      "@media (min-width: 48rem) { .thumb { width: 4rem; } }\n@keyframes pulse { from { opacity: 1; } 50% { opacity: 0.5; } }\n";
    expect(
      stylingProblems(["plugins/news/ui/src/Row.module.css"], text),
    ).toEqual([]);
  });

  it("passes a plain plugin sheet whose classes and keyframes start with the plugin's name", () => {
    const text = () =>
      ".news-row { margin: 0.5rem; & .news-meta { opacity: 0.5; } &:hover { opacity: 1; } }\n" +
      "@keyframes news-pulse { from { opacity: 1; } }\n";
    expect(stylingProblems(["plugins/news/ui/src/look.css"], text)).toEqual([]);
  });

  it("names an interface UI's plain sheet after its package", () => {
    const path = "packages/media/ui/src/look.css";
    const text = () => ".media-row { margin: 0.5rem; }\n.row { opacity: 1; }\n";
    expect(stylingProblems([path], text)).toEqual([
      `${path}:2: selects .row; a plugin sheet selects its own classes only (.media-…)`,
    ]);
  });

  it("refuses a plain plugin sheet's class or keyframes without the plugin's name", () => {
    const path = "plugins/news/ui/src/look.css";
    const text = () =>
      ".hidden { display: block; }\n@keyframes spin { from { opacity: 1; } }\n";
    expect(stylingProblems([path], text)).toEqual([
      `${path}:1: selects .hidden; a plugin sheet selects its own classes only (.news-…)`,
      `${path}:2: @keyframes spin; a plain plugin sheet's names start with news-`,
    ]);
  });

  it("refuses plugin sheet selectors that reach past its own classes", () => {
    const path = "plugins/news/ui/src/look.css";
    const text = () =>
      "img { display: block; }\n.news-row, a { color: var(--foreground); }\n:global(.hidden) { display: none; }\n";
    expect(stylingProblems([path], text)).toEqual([
      `${path}:1: selects img; a plugin sheet selects its own classes only (.news-…)`,
      `${path}:2: selects a; a plugin sheet selects its own classes only (.news-…)`,
      `${path}:3: selects :global(.hidden); a plugin sheet selects its own classes only (.news-…)`,
    ]);
  });

  it("refuses hex, px and Tailwind in a plugin sheet", () => {
    const path = "plugins/news/ui/src/Row.module.css";
    const text = () =>
      '@import "tailwindcss";\n.row {\n  color: #fff;\n  padding: 12px;\n  @apply p-2;\n}\n';
    expect(stylingProblems([path], text)).toEqual([
      `${path}:1: @import; a plugin sheet holds plain rules (Tailwind classes go in its TSX)`,
      `${path}:5: @apply; a plugin sheet holds plain rules (Tailwind classes go in its TSX)`,
      `${path}:3: color: #fff; colours come from the theme, sizes in rem`,
      `${path}:4: padding: 12px; colours come from the theme, sizes in rem`,
    ]);
  });

  it.each([
    "plugins/news/ui/look.css",
    "plugins/news/ui/dist/index-1a2b.css",
    "plugins/news/ui/src/look.scss",
  ])(
    "refuses the plugin UI's stylesheet %s outside ui/src/ or not CSS",
    (path) => {
      expect(stylingProblems([path], none)).toEqual([
        `${path}: a stylesheet; a plugin UI's sheets are .css files under ui/src/`,
      ]);
    },
  );

  it.each(["apps/web/src/styles/mobile.css", "packages/ui/src/look.scss"])(
    "refuses the stylesheet %s",
    (path) => {
      expect(stylingProblems([path], none)).toEqual([
        `${path}: a stylesheet; styling lives in the SDK, the Tailwind entry and plugin UIs`,
      ]);
    },
  );

  it("refuses an <svg> in TSX, by line", () => {
    const text = () =>
      'import { X } from "@phosphor-icons/react";\nexport const Dot = () => <svg viewBox="0 0 2 2" />;\n';
    expect(stylingProblems(["packages/ui/src/ui/Dot.tsx"], text)).toEqual([
      "packages/ui/src/ui/Dot.tsx:2: an <svg>; icons come from Phosphor",
    ]);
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
    const text = () =>
      `// The plugin's icon.\n${line.replace("LIB", "lucide-react")}\n`;
    for (const path of [
      "plugins/tapo/ui/src/index.tsx",
      "apps/web/src/core/icons.ts",
    ]) {
      expect(stylingProblems([path], text)).toEqual([
        `${path}:2: lucide-react; icons come from Phosphor`,
      ]);
    }
  });

  it("allows a Phosphor import", () => {
    const text = () => 'import { House } from "@phosphor-icons/react";\n';
    expect(stylingProblems(["plugins/tapo/ui/src/index.tsx"], text)).toEqual(
      [],
    );
  });

  it("leaves SVG in a fixture or a module that is not TSX", () => {
    const text = () => "const art = `<svg/>`;";
    expect(
      stylingProblems(
        ["apps/web/e2e/spotify.ts", "packages/ui/src/ui/qr.ts"],
        text,
      ),
    ).toEqual([]);
  });
});
