// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

const theme = postcss.parse(readFileSync(join(import.meta.dirname, "..", "sdk", "src", "theme.css"), "utf8"));

/** The custom properties a rule of the theme sets, by the rule's media query and selector. */
function tokens(media: string | null, selector: string): string[] {
  const names: string[] = [];
  theme.walkRules(selector, (rule) => {
    const parent = rule.parent;
    const query = parent?.type === "atrule" && "params" in parent ? String(parent.params) : null;
    if (query === media) rule.walkDecls(/^--/, (decl) => void names.push(decl.prop));
  });
  return names;
}

describe("the theme", () => {
  it("gives the light scheme only tokens the dark one has, and keeps it off the TV", () => {
    const dark = tokens(null, ":root");
    const light = tokens("(prefers-color-scheme: light)", ":root:not(.tv)");
    expect(light.length).toBeGreaterThan(0);
    expect(light.filter((name) => !dark.includes(name))).toEqual([]);
  });
});
