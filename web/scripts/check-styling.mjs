// Fails when the repository holds styling outside the SDK and the shell's sheets (docs/ui.md
// U4, U10): a stylesheet but the allowed ones, a flavour sheet that sets more than custom
// properties, or hand-drawn SVG in TSX (lucide draws icons).
//
//     node web/scripts/check-styling.mjs       every file git tracks or would add
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import postcss from "postcss";

/** The stylesheets the repository may hold, from its root, besides the flavour sheets. */
export const ALLOWED_CSS = [
  "web/src/styles/app.css", // the Tailwind entry
  "web/src/dashboard/grid.css", // react-grid-layout's classes, for the browser-only dashboard
];

const STYLESHEET = /\.(css|scss|sass|less|styl)$/;
const FLAVOR_SHEET = /^web\/sdk\/src\/flavors\/[^/]+\/flavor\.css$/;
const SVG = /<svg\b/;

/** The declarations in a flavour sheet that are not custom properties, and its at-rules. */
function flavorProblems(path, css) {
  const problems = [];
  const root = postcss.parse(css, { from: path });
  root.walkDecls((decl) => {
    if (!decl.prop.startsWith("--"))
      problems.push(`${path}:${decl.source?.start?.line ?? 0}: sets ${decl.prop}; a flavour sheet sets custom properties only`);
  });
  root.walkAtRules((rule) => {
    problems.push(`${path}:${rule.source?.start?.line ?? 0}: @${rule.name}; a flavour sheet sets custom properties only`);
  });
  return problems;
}

/** Why each file breaks the rule, or [] when none does; `text` reads a TSX file or a flavour sheet. */
export function stylingProblems(paths, text) {
  const problems = [];
  for (const path of paths) {
    if (FLAVOR_SHEET.test(path)) problems.push(...flavorProblems(path, text(path)));
    else if (STYLESHEET.test(path) && !ALLOWED_CSS.includes(path))
      problems.push(`${path}: a stylesheet; styling lives in the SDK and the Tailwind entry`);
    if (path.endsWith(".tsx")) {
      const lines = text(path).split("\n");
      lines.forEach((line, i) => {
        if (SVG.test(line)) problems.push(`${path}:${i + 1}: an <svg>; icons come from lucide`);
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
