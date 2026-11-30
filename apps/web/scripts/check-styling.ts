// Fails when the repository holds styling outside the SDK, the shell's sheets, the plugin
// UIs' sources and the TV app's sheet (docs/ui.md U4, U5, U10): a stylesheet but the allowed
// ones, a theme that sets more than custom properties or holds an at-rule but the light
// scheme's, a plugin sheet that selects past its own classes or holds hex, px or an at-rule
// but media, supports, container and keyframes, hand-drawn SVG in TSX, or an icon set other
// than Phosphor.
//
//     node apps/web/scripts/check-styling.ts       every file git tracks or would add
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import postcss, { type Node } from "postcss";

/** The stylesheets the repository may hold, from its root, besides the theme. */
export const ALLOWED_CSS: readonly string[] = [
  "apps/web/src/styles/app.css", // the Tailwind entry
  "packages/ui/src/tailwind.css", // the preset: the tokens as Tailwind colours, radii and utilities
  "apps/web/src/dashboard/grid.css", // react-grid-layout's classes, for the browser-only dashboard
  "apps/web/src/system/flow.css", // React Flow's variables, for the system map
  "apps/tv/app/src/app.css", // the TV app's own sheet: it shares nothing with the shell
];

const STYLESHEET = /\.(css|scss|sass|less|styl)$/;
// A plugin or interface UI's own sheets, which its build lists in its manifest (U5). An
// interface UI is a shared module in packages/ other than the SDK.
const PLUGIN_UI = /^(?:plugins\/[^/]+\/ui|packages\/(?!ui\/)[^/]+)\//;
const PLUGIN_CSS =
  /^(?:plugins\/([^/]+)\/ui|packages\/(?!ui\/)([^/]+))\/src\/.+\.css$/;
// The at-rules a plugin sheet may hold. No Tailwind ones: its build runs no Tailwind.
const PLUGIN_AT_RULES = new Set([
  "media",
  "supports",
  "container",
  "keyframes",
]);
const HEX = /#[0-9a-f]{3,8}\b/i;
const PX = /\b\d*\.?\d+px\b/;
export const THEME: string = "packages/ui/src/theme.css";
const LIGHT = "(prefers-color-scheme: light)";
const SVG = /<svg\b/;
const SCRIPT = /\.(ts|tsx|js|jsx|mjs)$/;
// An import or export line, the last line of a multi-line one, or a dynamic import.
const LUCIDE =
  /(?:^\s*(?:import|export)\b.*|^\s*\}?\s*from\s*|\bimport\s*\(\s*)["']lucide-react(?:\/[^"']*)?["']/;

/** The theme's declarations that are not custom properties, and its at-rules but the light scheme's. */
function themeProblems(path: string, css: string): string[] {
  const problems: string[] = [];
  const root = postcss.parse(css, { from: path });
  root.walkDecls((decl) => {
    if (!decl.prop.startsWith("--"))
      problems.push(
        `${path}:${decl.source?.start?.line ?? 0}: sets ${decl.prop}; the theme sets custom properties only`,
      );
  });
  root.walkAtRules((rule) => {
    if (rule.name === "media" && rule.params === LIGHT) return;
    problems.push(
      `${path}:${rule.source?.start?.line ?? 0}: @${rule.name}; the theme sets custom properties only`,
    );
  });
  return problems;
}

/** A plugin sheet's selectors that reach past the plugin's own classes (a plain sheet is
 * global and outside Tailwind's layers, so it beats every utility), its hex and px values,
 * and its at-rules but media, supports, container and keyframes. A module's classes and
 * keyframes are scoped by its build; a plain sheet's start with `<plugin>-`. */
function pluginSheetProblems(
  path: string,
  css: string,
  plugin: string,
): string[] {
  const problems: string[] = [];
  const at = (node: Node) => `${path}:${node.source?.start?.line ?? 0}`;
  const own = path.endsWith(".module.css") ? "." : `.${plugin}-`;
  const root = postcss.parse(css, { from: path });
  root.walkRules((rule) => {
    const parent = rule.parent;
    if (
      parent?.type === "atrule" &&
      "name" in parent &&
      String(parent.name).endsWith("keyframes")
    )
      return;
    const nested = rule.parent?.type === "rule";
    for (const selector of rule.selectors) {
      const scoped =
        selector.startsWith(own) || (nested && selector.startsWith("&"));
      if (!scoped || selector.includes(":global"))
        problems.push(
          `${at(rule)}: selects ${selector}; a plugin sheet selects its own classes only (${own}…)`,
        );
    }
  });
  root.walkAtRules((rule) => {
    const name = rule.name.replace(/^-\w+-/, "");
    if (!PLUGIN_AT_RULES.has(name))
      problems.push(
        `${at(rule)}: @${rule.name}; a plugin sheet holds plain rules (Tailwind classes go in its TSX)`,
      );
    else if (
      name === "keyframes" &&
      own !== "." &&
      !rule.params.startsWith(own.slice(1))
    )
      problems.push(
        `${at(rule)}: @keyframes ${rule.params}; a plain plugin sheet's names start with ${own.slice(1)}`,
      );
  });
  root.walkDecls((decl) => {
    if (HEX.test(decl.value) || PX.test(decl.value))
      problems.push(
        `${at(decl)}: ${decl.prop}: ${decl.value}; colours come from the theme, sizes in rem`,
      );
  });
  return problems;
}

/** Why each file breaks the rule, or [] when none does; `text` reads a script, the theme or a
 * plugin sheet. */
export function stylingProblems(
  paths: readonly string[],
  text: (path: string) => string,
): string[] {
  const problems: string[] = [];
  for (const path of paths) {
    const pluginSheet = PLUGIN_CSS.exec(path);
    if (path === THEME) problems.push(...themeProblems(path, text(path)));
    else if (pluginSheet) {
      const [, plugin, interfaceUi] = pluginSheet;
      problems.push(
        ...pluginSheetProblems(path, text(path), plugin ?? interfaceUi),
      );
    } else if (STYLESHEET.test(path) && PLUGIN_UI.test(path))
      problems.push(
        `${path}: a stylesheet; a plugin UI's sheets are .css files under ui/src/`,
      );
    else if (STYLESHEET.test(path) && !ALLOWED_CSS.includes(path))
      problems.push(
        `${path}: a stylesheet; styling lives in the SDK, the Tailwind entry and plugin UIs`,
      );
    if (SCRIPT.test(path)) {
      const lines = text(path).split("\n");
      lines.forEach((line, i) => {
        if (path.endsWith(".tsx") && SVG.test(line))
          problems.push(`${path}:${i + 1}: an <svg>; icons come from Phosphor`);
        if (LUCIDE.test(line))
          problems.push(
            `${path}:${i + 1}: lucide-react; icons come from Phosphor`,
          );
      });
    }
  }
  return problems;
}

function main(): void {
  const root = join(import.meta.dirname, "..", "..", "..");
  const listed = execFileSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard"],
    { cwd: root, encoding: "utf8" },
  );
  const paths = listed
    .split("\n")
    .filter((path) => path && existsSync(join(root, path)));
  const problems = stylingProblems(paths, (path) =>
    readFileSync(join(root, path), "utf8"),
  );
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exit(1);
  console.log(`Styling check: OK (${paths.length} files)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main();
