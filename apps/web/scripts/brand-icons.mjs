// Renders the brand SVG (apps/web/public/brand.svg) into PNG icons with resvg (docs/ui.md §8.4).
//
//     node apps/web/scripts/brand-icons.mjs launcher <dir>   icon.png (80) and largeIcon.png (130)
//     node apps/web/scripts/brand-icons.mjs web <dir>        the PWA icons and the touch icon
import { Resvg } from "@resvg/resvg-js";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const SVG = readFileSync(
  join(import.meta.dirname, "..", "public", "brand.svg"),
  "utf8",
);
// Android crops a maskable icon to its own shape, so the tile fills the square. The glyph
// stays inside the safe zone, the centre circle of 80% of the width.
const MASKABLE = SVG.replace(/(<rect\b[^>]*?)\s+rx="[^"]*"/, "$1");

const SETS = {
  launcher: { "icon.png": 80, "largeIcon.png": 130 },
  web: {
    "icon-192.png": 192,
    "icon-512.png": 512,
    "apple-touch-icon.png": 180,
    "icon-maskable-512.png": 512,
  },
};

/** The brand as a `size`×`size` PNG; a maskable one has square corners. */
export function renderPng(size, svg = SVG) {
  return new Resvg(svg, { fitTo: { mode: "width", value: size } })
    .render()
    .asPng();
}

const [set, out] = process.argv.slice(2);
if (!SETS[set] || !out) {
  console.error("usage: brand-icons.mjs launcher|web <dir>");
  process.exit(2);
}
for (const [name, size] of Object.entries(SETS[set]))
  writeFileSync(
    join(out, name),
    renderPng(size, name.includes("maskable") ? MASKABLE : SVG),
  );
console.log(
  `brand icons: wrote ${Object.keys(SETS[set]).join(", ")} to ${out}`,
);
