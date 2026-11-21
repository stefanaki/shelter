// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import postcss from "postcss";
import { describe, expect, it } from "vitest";
import { CARDS } from "../src/host/toneInk";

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
  it("gives the light scheme only tokens the dark one has", () => {
    const dark = tokens(null, ":root");
    const light = tokens("(prefers-color-scheme: light)", ":root");
    expect(light.length).toBeGreaterThan(0);
    expect(light.filter((name) => !dark.includes(name))).toEqual([]);
  });

  it("tones a card in both schemes", () => {
    const dark = tokens(null, "[data-tone]");
    const light = tokens("(prefers-color-scheme: light)", "[data-tone]");
    const toned = ["--tone-wash", "--tone-line", "--tone-fg", "--on", "--on-foreground"];
    expect(dark).toEqual(expect.arrayContaining(toned));
    expect(light).toEqual(expect.arrayContaining(toned));
    expect(light.filter((name) => !dark.includes(name) && !tokens(null, ":root").includes(name))).toEqual([]);
  });

  it("has the cards a tone's ink is measured against", () => {
    const cards: Record<string, string> = {};
    theme.walkDecls("--card", (decl) => {
      const rule = decl.parent;
      const query = rule?.parent?.type === "atrule" && "params" in rule.parent ? String(rule.parent.params) : "dark";
      if (rule?.type === "rule") cards[query] = decl.value;
    });
    expect(cards).toEqual({ dark: CARDS.dark.join(" "), "(prefers-color-scheme: light)": CARDS.light.join(" ") });
  });
});
