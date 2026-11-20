// Fails the build when CSS the TV loads uses a feature Chromium 87 (webOS 22) lacks
// (docs/ui.md §3). Chromium drops a rule it cannot parse, so these break the look silently.
//
//     node scripts/check-tv-css.mjs            the shell's tv entry in dist/
//     node scripts/check-tv-css.mjs a.css …    the given files
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import postcss from "postcss";

const AT_RULES = {
  layer: "@layer (Chrome 99)",
  container: "@container (Chrome 105)",
};

const PROPERTIES = {
  translate: "the translate property (Chrome 104)",
  scale: "the scale property (Chrome 104)",
  rotate: "the rotate property (Chrome 104)",
  "aspect-ratio": "aspect-ratio (Chrome 88)",
};

const VALUES = [
  [/color-mix\(/i, "color-mix() (Chrome 111)"],
  [/\b(?:ok)?(?:lab|lch)\(/i, "oklch()/lab() (Chrome 111)"],
  [/[\d.](?:d|s|l)v(?:h|w|min|max|b|i)\b/i, "dvh/svh/lvh units (Chrome 108)"],
];

/** Why each part of `css` fails on Chromium 87, or [] when none does. */
export function cssProblems(css, from = "input.css") {
  const problems = [];
  const at = (node, what) => {
    const line = node.source?.start?.line ?? 0;
    problems.push(`${from}:${line}: ${what}`);
  };
  const root = postcss.parse(css, { from });
  root.walkAtRules((rule) => {
    const name = rule.name.toLowerCase();
    if (name in AT_RULES) at(rule, AT_RULES[name]);
    for (const [pattern, what] of VALUES) if (pattern.test(rule.params)) at(rule, what);
  });
  root.walkRules((rule) => {
    for (const selector of rule.selectors ?? []) {
      if (/:has\(/i.test(selector)) at(rule, `:has() (Chrome 105) in ${selector}`);
      // Preflight resets target elements and lose little when dropped; a class is a component.
      else if (/:(?:where|is)\(/i.test(selector) && /\.[A-Za-z_\\-]/.test(selector))
        at(rule, `:where()/:is() (Chrome 88) in ${selector}`);
    }
  });
  root.walkDecls((decl) => {
    const prop = decl.prop.toLowerCase();
    if (prop in PROPERTIES) at(decl, PROPERTIES[prop]);
    for (const [pattern, what] of VALUES) if (pattern.test(decl.value)) at(decl, what);
  });
  return problems;
}

/** The stylesheets `dist/tv/index.html` links. */
export function tvStylesheets(dist) {
  const html = readFileSync(join(dist, "tv", "index.html"), "utf8");
  const hrefs = [...html.matchAll(/<link[^>]+rel="stylesheet"[^>]*href="([^"]+)"/g)].map((m) => m[1]);
  return hrefs.map((href) =>
    href.startsWith("/") ? join(dist, href) : join(dirname(join(dist, "tv", "index.html")), href),
  );
}

function main() {
  const given = process.argv.slice(2);
  const files = given.length > 0 ? given : tvStylesheets(join(import.meta.dirname, "..", "dist"));
  if (files.length === 0) {
    console.error("TV CSS check: the tv entry links no stylesheet");
    process.exit(1);
  }
  const problems = files.flatMap((file) => cssProblems(readFileSync(file, "utf8"), file));
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exit(1);
  console.log(`TV CSS check: OK (${files.length} stylesheet(s), Chromium 87)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
