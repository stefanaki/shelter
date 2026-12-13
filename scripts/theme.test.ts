// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import postcss from "postcss";
import { describe, expect, it } from "vitest";
import { CARDS } from "../apps/web/src/host/toneInk";

const theme = postcss.parse(
  readFileSync(
    join(import.meta.dirname, "..", "packages", "ui", "src", "theme.css"),
    "utf8",
  ),
);

/** The custom properties a rule of the theme sets, by the rule's media query and selector. */
function tokens(media: string | null, selector: string): string[] {
  const names: string[] = [];
  theme.walkRules(selector, (rule) => {
    const parent = rule.parent;
    const query =
      parent?.type === "atrule" && "params" in parent
        ? String(parent.params)
        : null;
    if (query === media)
      rule.walkDecls(/^--/, (decl) => void names.push(decl.prop));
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
    const toned = ["--tone-wash", "--tone-ink", "--on", "--on-foreground"];
    expect(dark).toEqual(expect.arrayContaining(toned));
    expect(light).toEqual(expect.arrayContaining(toned));
    expect(
      light.filter(
        (name) => !dark.includes(name) && !tokens(null, ":root").includes(name),
      ),
    ).toEqual([]);
  });

  it("keeps the scheme's own on colour where a toned card sets it again", () => {
    const declared: string[] = [];
    theme.walkDecls("--on-untoned", (decl) => {
      const rule = decl.parent;
      if (rule?.type === "rule")
        declared.push(`${rule.selector} ${decl.value}`);
    });
    expect(declared).toEqual([":root var(--on)"]);
  });

  it("has the cards a tone's ink is measured against", () => {
    const cards: Record<string, string> = {};
    theme.walkDecls("--card", (decl) => {
      const rule = decl.parent;
      const query =
        rule?.parent?.type === "atrule" && "params" in rule.parent
          ? String(rule.parent.params)
          : "dark";
      if (rule?.type === "rule") cards[query] = decl.value;
    });
    const rgb = (c: readonly number[]) => `rgb(${c.join(" ")})`;
    expect(cards).toEqual({
      dark: rgb(CARDS.dark),
      "(prefers-color-scheme: light)": rgb(CARDS.light),
    });
  });
});

describe("the light scheme", () => {
  const values: Record<string, [number, number, number]> = {};
  theme.walkRules(":root", (rule) => {
    const parent = rule.parent;
    if (parent?.type !== "atrule" || !("params" in parent)) return;
    if (parent.params !== "(prefers-color-scheme: light)") return;
    rule.walkDecls(/^--/, (decl) => {
      const m = /^rgb\((\d+) (\d+) (\d+)\)$/.exec(decl.value);
      if (m) values[decl.prop] = [Number(m[1]), Number(m[2]), Number(m[3])];
    });
  });
  const linear = (c: number) =>
    c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4;
  const luminance = ([r, g, b]: [number, number, number]) =>
    0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  const contrast = (a: string, b: string) => {
    const [x, y] = [luminance(values[a]!), luminance(values[b]!)];
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  };
  const SURFACES = ["--card", "--background", "--accent"];

  it.each(["--on", "--input", "--offline"])(
    "draws %s at 3:1 on the card, the page and an accent row (WCAG 1.4.11)",
    (token) => {
      for (const surface of SURFACES)
        expect(contrast(token, surface), surface).toBeGreaterThanOrEqual(3);
    },
  );

  it("holds on's dark thumb, and a white one on an unchecked track", () => {
    expect(contrast("--on-foreground", "--on")).toBeGreaterThanOrEqual(4.5);
    expect(contrast("--card", "--input")).toBeGreaterThanOrEqual(3);
  });

  it("words a warning at 4.5:1, and draws the focus ring at 3:1", () => {
    for (const surface of ["--card", "--background"]) {
      expect(contrast("--warning", surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrast("--ring", surface)).toBeGreaterThanOrEqual(3);
    }
    expect(
      contrast("--warning-foreground", "--warning"),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps on, warning and destructive apart in hue", () => {
    const hue = (token: string) => {
      const [r = 0, g = 0, b = 0] = values[token]!.map(linear);
      const l = Math.cbrt(
        0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b,
      );
      const m = Math.cbrt(
        0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b,
      );
      const s = Math.cbrt(
        0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b,
      );
      const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
      const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
      return (Math.atan2(bb, a) * 180) / Math.PI;
    };
    expect(hue("--on") - hue("--warning")).toBeGreaterThanOrEqual(20);
    expect(hue("--warning") - hue("--destructive")).toBeGreaterThanOrEqual(15);
  });

  it("keeps offline lighter than muted words", () => {
    expect(luminance(values["--offline"]!)).toBeGreaterThan(
      luminance(values["--muted-foreground"]!),
    );
  });
});

describe("the preset", () => {
  const preset = postcss.parse(
    readFileSync(
      join(import.meta.dirname, "..", "packages", "ui", "src", "tailwind.css"),
      "utf8",
    ),
  );
  const colours: [string, string][] = [];
  preset.walkAtRules("theme", (rule) =>
    rule.walkDecls(
      /^--color-/,
      (decl) => void colours.push([decl.prop, decl.value]),
    ),
  );

  it("drops Tailwind's palette", () => {
    expect(colours[0]).toEqual(["--color-*", "initial"]);
  });

  it("maps the theme's colour tokens, each a whole colour in both schemes", () => {
    const mapped = new Map(
      colours
        .slice(1)
        .map(([prop, value]) => [prop, /^var\((--[\w-]+)\)$/.exec(value)?.[1]]),
    );
    expect(mapped.get("--color-tone")).toBe("--tone-ink");
    mapped.delete("--color-tone");
    expect(mapped.get("--color-on-untoned")).toBe("--on-untoned");
    mapped.delete("--color-on-untoned");
    const tokens = [...mapped.values()];
    const WHOLE = /^rgb\(\d+ \d+ \d+\)$/;
    /** The `:root` colour tokens of a scheme: the properties whose value is a colour or RGB channels. */
    const colourTokens = (media: string | null) => {
      const values: Record<string, string> = {};
      theme.walkRules(":root", (rule) => {
        const parent = rule.parent;
        const query =
          parent?.type === "atrule" && "params" in parent
            ? String(parent.params)
            : null;
        if (query === media)
          rule.walkDecls(
            /^--/,
            (decl) => void (values[decl.prop] = decl.value),
          );
      });
      return Object.entries(values).filter(([, value]) =>
        /^(rgb\(|\d+ \d+ \d+$)/.test(value),
      );
    };
    const dark = colourTokens(null);
    expect(dark.map(([name]) => name).sort()).toEqual([...tokens].sort());
    for (const [name, value] of [
      ...dark,
      ...colourTokens("(prefers-color-scheme: light)"),
    ])
      expect(value, name).toMatch(WHOLE);
  });
});
