// Fails when the repository holds styling outside the SDK and the shell's sheets (docs/ui.md
// U4, U10): a stylesheet but the allowed ones, hand-drawn SVG in TSX, or an icon set other than
// Phosphor.
//
//     node web/scripts/check-styling.mjs       every file git tracks or would add
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** The stylesheets the repository may hold, from its root. */
export const ALLOWED_CSS = [
  "web/sdk/src/theme.css", // the token sheet
  "web/src/styles/app.css", // the Tailwind entry
  "web/src/dashboard/grid.css", // react-grid-layout's classes, for the browser-only dashboard
];

const STYLESHEET = /\.(css|scss|sass|less|styl)$/;
const SVG = /<svg\b/;
const SCRIPT = /\.(ts|tsx|js|jsx|mjs)$/;
// An import or export line, the last line of a multi-line one, or a dynamic import.
const LUCIDE = /(?:^\s*(?:import|export)\b.*|^\s*\}?\s*from\s*|\bimport\s*\(\s*)["']lucide-react(?:\/[^"']*)?["']/;

/** Why each file breaks the rule, or [] when none does; `text` reads a script. */
export function stylingProblems(paths, text) {
  const problems = [];
  for (const path of paths) {
    if (STYLESHEET.test(path) && !ALLOWED_CSS.includes(path))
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
