// @vitest-environment node
import { describe, expect, it } from "vitest";
import { ALLOWED_CSS, stylingProblems } from "./check-styling.mjs";

const none = () => "";

describe("the styling check", () => {
  it("allows the Tailwind entry and the dashboard grid's sheet", () => {
    expect(stylingProblems(ALLOWED_CSS, none)).toEqual([]);
  });

  it("passes a flavour sheet that sets only custom properties", () => {
    const text = () => ':root { --background: 9 9 11; }\nhtml[data-daypart="night"] { --surface-app-image: none; }\n';
    expect(stylingProblems(["web/sdk/src/flavors/shadcn/flavor.css"], text)).toEqual([]);
  });

  it("refuses a flavour sheet that sets color, by line", () => {
    const text = () => ":root {\n  --foreground: 244 244 245;\n  color: white;\n}\n";
    expect(stylingProblems(["web/sdk/src/flavors/dusk/flavor.css"], text)).toEqual([
      "web/sdk/src/flavors/dusk/flavor.css:3: sets color; a flavour sheet sets custom properties only",
    ]);
  });

  it("refuses an at-rule in a flavour sheet", () => {
    const text = () => '@import "extra.css";\n:root { --radius: 1rem; }\n';
    expect(stylingProblems(["web/sdk/src/flavors/dusk/flavor.css"], text)).toEqual([
      "web/sdk/src/flavors/dusk/flavor.css:1: @import; a flavour sheet sets custom properties only",
    ]);
  });

  it.each(["web/sdk/src/theme.css", "web/sdk/src/flavors/dusk/extra.css", "web/sdk/src/flavors/flavor.css"])(
    "refuses the stylesheet %s beside the flavour sheets",
    (path) => {
      expect(stylingProblems([path], none)).toEqual([`${path}: a stylesheet; styling lives in the SDK and the Tailwind entry`]);
    },
  );

  it.each(["plugins/tapo/ui/src/card.module.css", "web/src/styles/tv.css", "web/sdk/src/look.scss"])("refuses the stylesheet %s", (path) => {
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
