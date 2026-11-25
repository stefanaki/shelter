// A small Markdown reader for text from the assistant and from plugin views (`Markdown`).
// It builds a tree that components draw as React elements; no HTML is ever injected, so text
// from a model or a device can't add markup. It tolerates half-written input, because replies
// are drawn while they stream in: an unclosed marker simply stays literal text.
//
// Covered: paragraphs (single newlines are line breaks), headings, bold, italic, strikethrough,
// inline code, fenced code, links (http, https and mailto only), bare URLs, bullet and numbered
// lists (nested), block quotes, rules and GFM tables.

export type Inline =
  | string
  | { t: "br" }
  | { t: "code"; text: string }
  | { t: "strong" | "em" | "del"; children: Inline[] }
  | { t: "link"; href: string | null; children: Inline[] };

type Align = "left" | "center" | "right" | null;

export type Block =
  | { t: "p"; inline: Inline[] }
  | { t: "h"; level: number; inline: Inline[] }
  | { t: "code"; text: string; lang: string }
  | { t: "list"; ordered: boolean; start: number; items: Block[][] }
  | { t: "quote"; blocks: Block[] }
  | { t: "hr" }
  | { t: "table"; align: Align[]; head: Inline[][]; rows: Inline[][][] };

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([\w+#.-]*)/;
const HR = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const QUOTE = /^ {0,3}> ?(.*)$/;
const ITEM = /^([ \t]*)([-*+]|\d{1,9}[.)])([ \t]+|$)(.*)$/;
const TABLE_SEP =
  /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;

export function parseMarkdown(src: string): Block[] {
  return blocks(src.replace(/\r\n?/g, "\n").split("\n"));
}

/** The text without its formatting, e.g. for reading a reply aloud. */
export function plainText(src: string): string {
  return parseMarkdown(src).map(blockText).filter(Boolean).join("\n\n");
}

// -- blocks -------------------------------------------------------------------------

function startsBlock(line: string): boolean {
  return (
    FENCE.test(line) ||
    HR.test(line) ||
    HEADING.test(line) ||
    QUOTE.test(line) ||
    ITEM.test(line)
  );
}

function blocks(lines: string[]): Block[] {
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i++;
      continue;
    }
    let m: RegExpExecArray | null;
    if ((m = FENCE.exec(line))) {
      const fence = m[1]!;
      const close = new RegExp(
        `^ {0,3}\\${fence[0]}{${fence.length},}[ \\t]*$`,
      );
      const body: string[] = [];
      i++;
      while (i < lines.length && !close.test(lines[i]!)) body.push(lines[i++]!);
      i++; // the closing fence; while streaming there may be none yet
      out.push({ t: "code", text: body.join("\n"), lang: m[2] ?? "" });
    } else if (HR.test(line)) {
      out.push({ t: "hr" });
      i++;
    } else if ((m = HEADING.exec(line))) {
      out.push({ t: "h", level: m[1]!.length, inline: inline(m[2] ?? "") });
      i++;
    } else if (QUOTE.test(line)) {
      const body: string[] = [];
      while (
        i < lines.length &&
        lines[i]!.trim() &&
        (QUOTE.test(lines[i]!) || !startsBlock(lines[i]!))
      ) {
        body.push(lines[i]!.replace(QUOTE, "$1"));
        i++;
      }
      out.push({ t: "quote", blocks: blocks(body) });
    } else if (ITEM.test(line)) {
      i = list(lines, i, out);
    } else {
      const table = line.includes("|") ? tableAt(lines, i) : null;
      if (table) {
        out.push(table.block);
        i = table.end;
        continue;
      }
      const para = [line.trim()];
      i++;
      while (i < lines.length && lines[i]!.trim() && !startsBlock(lines[i]!))
        para.push(lines[i++]!.trim());
      out.push({ t: "p", inline: inline(para.join("\n")) });
    }
  }
  return out;
}

function indent(line: string): number {
  let n = 0;
  for (const ch of line) {
    if (ch === " ") n++;
    else if (ch === "\t") n += 4 - (n % 4);
    else break;
  }
  return n;
}

function dedent(line: string, by: number): string {
  let n = 0;
  let i = 0;
  while (i < line.length && n < by && (line[i] === " " || line[i] === "\t")) {
    n += line[i] === "\t" ? 4 - (n % 4) : 1;
    i++;
  }
  return line.slice(i);
}

/** A list starting at `start`; returns the index after it. Lines indented past the list's
 * own markers belong to the item above (nested lists, more paragraphs). */
function list(lines: string[], start: number, out: Block[]): number {
  const first = ITEM.exec(lines[start]!)!;
  const base = indent(first[1]!);
  const ordered = /\d/.test(first[2]!);
  const sameList = (m: RegExpExecArray | null) =>
    m !== null && indent(m[1]!) <= base + 1 && /\d/.test(m[2]!) === ordered;
  const items: string[][] = [];
  let width = 0; // where the current item's text starts
  let i = start;
  while (i < lines.length) {
    const line = lines[i]!;
    const m = ITEM.exec(line);
    if (sameList(m)) {
      items.push([m![4]!]);
      const gap = m![3]!.length;
      width = indent(m![1]!) + m![2]!.length + (gap === 0 || gap > 4 ? 1 : gap);
      i++;
      continue;
    }
    if (m && indent(m[1]!) <= base + 1) break; // a list of the other kind starts
    const item = items[items.length - 1]!;
    if (!line.trim()) {
      let j = i + 1;
      while (j < lines.length && !lines[j]!.trim()) j++;
      if (
        j < lines.length &&
        indent(lines[j]!) > base &&
        !sameList(ITEM.exec(lines[j]!))
      ) {
        item.push("");
        i++;
      } else if (j < lines.length && sameList(ITEM.exec(lines[j]!))) {
        i = j;
      } else {
        break;
      }
      continue;
    }
    if (indent(line) > base) {
      item.push(dedent(line, width));
      i++;
    } else if (!startsBlock(line) && lines[i - 1]!.trim()) {
      item.push(line.trim()); // a wrapped line of the item's text
      i++;
    } else {
      break;
    }
  }
  out.push({
    t: "list",
    ordered,
    start: ordered ? parseInt(first[2]!, 10) : 1,
    items: items.map(blocks),
  });
  return i;
}

function cells(line: string): string[] {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
  return s.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
}

function tableAt(
  lines: string[],
  i: number,
): { block: Block; end: number } | null {
  const sep = lines[i + 1];
  if (sep === undefined || !TABLE_SEP.test(sep)) return null;
  const head = cells(lines[i]!);
  const align: Align[] = cells(sep).map((c) =>
    c.startsWith(":") && c.endsWith(":")
      ? "center"
      : c.endsWith(":")
        ? "right"
        : c.startsWith(":")
          ? "left"
          : null,
  );
  if (align.length !== head.length) return null;
  const rows: Inline[][][] = [];
  let j = i + 2;
  while (
    j < lines.length &&
    lines[j]!.trim() &&
    lines[j]!.includes("|") &&
    !startsBlock(lines[j]!)
  ) {
    const row = cells(lines[j]!);
    rows.push(head.map((_, k) => inline(row[k] ?? "")));
    j++;
  }
  return { block: { t: "table", align, head: head.map(inline), rows }, end: j };
}

// -- inline -------------------------------------------------------------------------

const INLINE = new RegExp(
  [
    /\\([\\`*_{}[\]()#+\-.!|~>])/.source, // 1 escaped character
    /(`+)([^`]|[^`][\s\S]*?[^`])\2(?!`)/.source, // 2, 3 code
    /\*\*\*(?=\S)([\s\S]*?\S)\*\*\*(?!\*)/.source, // 4 bold italic
    /\*\*(?=\S)([\s\S]*?\S)\*\*/.source, // 5 bold
    /__(?=\S)([\s\S]*?\S)__(?!\w)/.source, // 6 bold
    /\*(?=[^\s*])([\s\S]*?[^\s*])\*(?!\*)/.source, // 7 italic
    /(?<!\w)_(?=[^\s_])([\s\S]*?[^\s_])_(?!\w)/.source, // 8 italic (not inside snake_case)
    /~~(?=\S)([\s\S]*?\S)~~/.source, // 9 strikethrough
    /\[([^\]\n]+)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/.source, // 10, 11 link
    /(https?:\/\/[^\s<>]*[^\s<>.,;:!?'")\]*_])/.source, // 12 bare URL
    /\n/.source, // line break
  ].join("|"),
  "g",
);

const SAFE_HREF = /^(https?:|mailto:)/i;

function trimCode(s: string): string {
  return s.length > 2 && s.startsWith(" ") && s.endsWith(" ") && s.trim()
    ? s.slice(1, -1)
    : s;
}

export function inline(src: string): Inline[] {
  const out: Inline[] = [];
  const text = (s: string) => {
    if (!s) return;
    const prev = out[out.length - 1];
    if (typeof prev === "string") out[out.length - 1] = prev + s;
    else out.push(s);
  };
  const re = new RegExp(INLINE.source, "g"); // own copy: this function recurses
  let last = 0;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    text(src.slice(last, m.index));
    last = re.lastIndex;
    const [, esc, , code, both, b1, b2, e1, e2, del, label, href, url] = m;
    if (esc !== undefined) text(esc);
    else if (code !== undefined) out.push({ t: "code", text: trimCode(code) });
    else if (both !== undefined)
      out.push({
        t: "strong",
        children: [{ t: "em", children: inline(both) }],
      });
    else if (b1 !== undefined || b2 !== undefined)
      out.push({ t: "strong", children: inline((b1 ?? b2)!) });
    else if (e1 !== undefined || e2 !== undefined)
      out.push({ t: "em", children: inline((e1 ?? e2)!) });
    else if (del !== undefined) out.push({ t: "del", children: inline(del) });
    else if (label !== undefined)
      out.push({
        t: "link",
        href: SAFE_HREF.test(href!) ? href! : null,
        children: inline(label),
      });
    else if (url !== undefined)
      out.push({ t: "link", href: url, children: [url] });
    else out.push({ t: "br" });
  }
  text(src.slice(last));
  return out;
}

// -- plain text ---------------------------------------------------------------------

function inlineText(nodes: Inline[]): string {
  return nodes
    .map((n) =>
      typeof n === "string"
        ? n
        : n.t === "br"
          ? "\n"
          : n.t === "code"
            ? n.text
            : inlineText(n.children),
    )
    .join("");
}

function blockText(b: Block): string {
  switch (b.t) {
    case "p":
    case "h":
      return inlineText(b.inline);
    case "code":
      return b.text;
    case "hr":
      return "";
    case "quote":
      return b.blocks.map(blockText).join("\n");
    case "list":
      return b.items
        .map(
          (item, k) =>
            `${b.ordered ? `${b.start + k}.` : "•"} ${item.map(blockText).join("\n")}`,
        )
        .join("\n");
    case "table":
      return [b.head, ...b.rows]
        .map((row) => row.map(inlineText).join(", "))
        .join("\n");
  }
}
