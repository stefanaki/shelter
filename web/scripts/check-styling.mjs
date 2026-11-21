// Fails when the repository holds styling outside the SDK, the shell's sheets and the TV
// app's sheet (docs/ui.md U4, U10): a stylesheet but the allowed ones, a theme that sets
// more than custom properties or holds an at-rule but the light scheme's, hand-drawn SVG in
// TSX, or an icon set other than Phosphor.
//
//     node web/scripts/check-styling.mjs       every file git tracks or would add
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import postcss from "postcss";

/** The stylesheets the repository may hold, from its root, besides the theme. */
export const ALLOWED_CSS = [
  "web/src/styles/app.css", // the Tailwind entry
  "web/sdk/src/tailwind.css", // the preset: the tokens as Tailwind colours, radii and utilities
  "web/src/dashboard/grid.css", // react-grid-layout's classes, for the browser-only dashboard
  "webos/app/src/app.css", // the TV app's own sheet: it shares nothing with the shell
];

const STYLESHEET = /\.(css|scss|sass|less|styl)$/;
export const THEME = "web/sdk/src/theme.css";
const LIGHT = "(prefers-color-scheme: light)";
const SVG = /<svg\b/;
const SCRIPT = /\.(ts|tsx|js|jsx|mjs)$/;
// An import or export line, the last line of a multi-line one, or a dynamic import.
const LUCIDE = /(?:^\s*(?:import|export)\b.*|^\s*\}?\s*from\s*|\bimport\s*\(\s*)["']lucide-react(?:\/[^"']*)?["']/;

/** The theme's declarations that are not custom properties, and its at-rules but the light scheme's. */
function themeProblems(path, css) {
  const problems = [];
  const root = postcss.parse(css, { from: path });
  root.walkDecls((decl) => {
    if (!decl.prop.startsWith("--"))
      problems.push(`${path}:${decl.source?.start?.line ?? 0}: sets ${decl.prop}; the theme sets custom properties only`);
  });
  root.walkAtRules((rule) => {
    if (rule.name === "media" && rule.params === LIGHT) return;
    problems.push(`${path}:${rule.source?.start?.line ?? 0}: @${rule.name}; the theme sets custom properties only`);
  });
  return problems;
}

/** Why each file breaks the rule, or [] when none does; `text` reads a script or the theme. */
export function stylingProblems(paths, text) {
  const problems = [];
  for (const path of paths) {
    if (path === THEME) problems.push(...themeProblems(path, text(path)));
    else if (STYLESHEET.test(path) && !ALLOWED_CSS.includes(path))
      problems.push(`${path}: a stylesheet; styling lives in the SDK and the Tailwind entry`);
    if (SCRIPT.test(path)) {
      const lines = text(path).split("\n");
      lines.forEach((line, i) => {
        if (path.endsWith(".tsx") && SVG.test(line)) problems.push(`${path}:${i + 1}: an <svg>; icons come from Phosphor`);
        if (LUCIDE.test(line)) problems.push(`${path}:${i + 1}: lucide-react; icons come from Phosphor`);
      });
    }
  }
  return problems;
}

function main() {
  const root = join(import.meta.dirname, "..", "..");
  const listed = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" });
  const paths = listed.split("\n").filter((path) => path && existsSync(join(root, path)));
  const problems = stylingProblems(paths, (path) => readFileSync(join(root, path), "utf8"));
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exit(1);
  console.log(`Styling check: OK (${paths.length} files)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
