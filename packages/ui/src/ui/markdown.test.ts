import { describe, expect, test } from "vitest";
import { inline, parseMarkdown, plainText } from "./markdown";

describe("markdown", () => {
  test("inline formatting", () => {
    expect(inline("**Bold**, *it*, _it_, ~~gone~~ and `light_set`")).toEqual([
      { t: "strong", children: ["Bold"] },
      ", ",
      { t: "em", children: ["it"] },
      ", ",
      { t: "em", children: ["it"] },
      ", ",
      { t: "del", children: ["gone"] },
      " and ",
      { t: "code", text: "light_set" },
    ]);
    expect(inline("***both***")).toEqual([
      { t: "strong", children: [{ t: "em", children: ["both"] }] },
    ]);
    expect(inline("snake_case_name and 2 * 3 * 4 stay as they are")).toEqual([
      "snake_case_name and 2 * 3 * 4 stay as they are",
    ]);
    expect(inline("\\*not italic\\*")).toEqual(["*not italic*"]);
    expect(inline("`a **b** c`")).toEqual([{ t: "code", text: "a **b** c" }]);
  });

  test("half-written markers stay literal while a reply streams in", () => {
    expect(inline("Turning **on the")).toEqual(["Turning **on the"]);
    expect(inline("see `code")).toEqual(["see `code"]);
    expect(parseMarkdown("```js\nconst a = 1")).toEqual([
      { t: "code", text: "const a = 1", lang: "js" },
    ]);
  });

  test("links: only http, https and mailto become links", () => {
    expect(
      inline("[Docs](https://example.com) and [x](javascript:alert(1))"),
    ).toEqual([
      { t: "link", href: "https://example.com", children: ["Docs"] },
      " and ",
      { t: "link", href: null, children: ["x"] },
      ")",
    ]);
    expect(inline("at https://example.com/a_b.")).toEqual([
      "at ",
      {
        t: "link",
        href: "https://example.com/a_b",
        children: ["https://example.com/a_b"],
      },
      ".",
    ]);
  });

  test("paragraphs, line breaks, headings and rules", () => {
    expect(parseMarkdown("## Done\nLine one\nline two\n\n---\n\nNext")).toEqual(
      [
        { t: "h", level: 2, inline: ["Done"] },
        { t: "p", inline: ["Line one", { t: "br" }, "line two"] },
        { t: "hr" },
        { t: "p", inline: ["Next"] },
      ],
    );
    expect(parseMarkdown("#hashtag")).toEqual([
      { t: "p", inline: ["#hashtag"] },
    ]);
  });

  test("lists, nested and numbered, right after a paragraph", () => {
    const md =
      "Found:\n1. **Blade Runner** (1982)\n   - Director's cut\n2. Blade Runner 2049\n\nPick one.";
    expect(parseMarkdown(md)).toEqual([
      { t: "p", inline: ["Found:"] },
      {
        t: "list",
        ordered: true,
        start: 1,
        items: [
          [
            {
              t: "p",
              inline: [{ t: "strong", children: ["Blade Runner"] }, " (1982)"],
            },
            {
              t: "list",
              ordered: false,
              start: 1,
              items: [[{ t: "p", inline: ["Director's cut"] }]],
            },
          ],
          [{ t: "p", inline: ["Blade Runner 2049"] }],
        ],
      },
      { t: "p", inline: ["Pick one."] },
    ]);
    const nested = parseMarkdown("- a\n  - b\n- c");
    expect(nested).toHaveLength(1);
    expect(nested[0]).toMatchObject({
      t: "list",
      items: [[{ t: "p" }, { t: "list" }], [{ t: "p" }]],
    });
    expect(parseMarkdown("3. third")[0]).toMatchObject({
      t: "list",
      ordered: true,
      start: 3,
    });
  });

  test("tables and quotes", () => {
    const [table] = parseMarkdown(
      "| Light | Level |\n|:--|--:|\n| Strip | **25%** |\n| Bulb |",
    );
    expect(table).toEqual({
      t: "table",
      align: ["left", "right"],
      head: [["Light"], ["Level"]],
      rows: [
        [["Strip"], [{ t: "strong", children: ["25%"] }]],
        [["Bulb"], []],
      ],
    });
    expect(parseMarkdown("> note\n> more")).toEqual([
      {
        t: "quote",
        blocks: [{ t: "p", inline: ["note", { t: "br" }, "more"] }],
      },
    ]);
    // A pipe in prose is not a table.
    expect(parseMarkdown("a | b")).toEqual([{ t: "p", inline: ["a | b"] }]);
  });

  test("plain text for reading aloud", () => {
    expect(
      plainText("## Done\nDimmed **both** lights.\n\n- Strip: `25%`\n- Bulb"),
    ).toBe("Done\n\nDimmed both lights.\n\n• Strip: 25%\n• Bulb");
  });
});
