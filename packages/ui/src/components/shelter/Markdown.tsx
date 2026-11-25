// Markdown drawn with tokens (ui/markdown.ts parses it): the assistant's answers, plugin text.
// Tables scroll sideways inside their own box; code wraps (docs/ui.md §5, §9).
import { Fragment, useMemo, type ReactNode } from "react";
import { cn } from "../../lib/utils";
import { parseMarkdown, type Block, type Inline } from "../../ui/markdown";
import { ScrollArea, ScrollBar } from "../ui/scroll-area";

export function Markdown({ source }: { source: string }) {
  const blocks = useMemo(() => parseMarkdown(source), [source]);
  return (
    <div className="flex min-w-0 flex-col gap-3 wrap-break-word text-sm leading-relaxed">
      {blocks.map(block)}
    </div>
  );
}

const HEADING = [
  "text-lg font-semibold",
  "text-base font-semibold",
  "text-sm font-semibold",
] as const;
const ALIGN = {
  left: "text-left",
  center: "text-center",
  right: "text-right",
} as const;

function block(b: Block, key: number): ReactNode {
  switch (b.t) {
    case "p":
      return <p key={key}>{inlines(b.inline)}</p>;
    case "h": {
      const Tag = b.level <= 2 ? "h3" : "h4";
      return (
        <Tag key={key} className={HEADING[Math.min(b.level, 3) - 1]}>
          {inlines(b.inline)}
        </Tag>
      );
    }
    case "code":
      return (
        <pre
          key={key}
          className="whitespace-pre-wrap wrap-break-word rounded-md bg-muted p-3 font-mono text-xs"
        >
          <code>{b.text}</code>
        </pre>
      );
    case "list": {
      const items = b.items.map((item, i) => (
        <li
          key={i}
          className="flex flex-col gap-1 marker:text-muted-foreground"
        >
          {item.map(block)}
        </li>
      ));
      return b.ordered ? (
        <ol
          key={key}
          start={b.start === 1 ? undefined : b.start}
          className="flex list-decimal flex-col gap-1 pl-5"
        >
          {items}
        </ol>
      ) : (
        <ul key={key} className="flex list-disc flex-col gap-1 pl-5">
          {items}
        </ul>
      );
    }
    case "quote":
      return (
        <blockquote
          key={key}
          className="flex flex-col gap-2 border-l-2 pl-3 text-muted-foreground"
        >
          {b.blocks.map(block)}
        </blockquote>
      );
    case "hr":
      return <hr key={key} className="border-border" />;
    case "table":
      return (
        // A wide table scrolls sideways inside the message (docs/ui.md §9).
        <ScrollArea key={key} className="min-w-0">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b">
                {b.head.map((cell, i) => (
                  <th
                    key={i}
                    className={cn(
                      "px-2 py-1 font-medium",
                      ALIGN[b.align[i] ?? "left"],
                    )}
                  >
                    {inlines(cell)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {b.rows.map((row, r) => (
                <tr key={r} className="border-b last:border-b-0">
                  {row.map((cell, i) => (
                    <td
                      key={i}
                      className={cn("px-2 py-1", ALIGN[b.align[i] ?? "left"])}
                    >
                      {inlines(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <ScrollBar orientation="horizontal" />
        </ScrollArea>
      );
  }
}

function inlines(nodes: Inline[]): ReactNode[] {
  return nodes.map(span);
}

function span(n: Inline, key: number): ReactNode {
  if (typeof n === "string") return <Fragment key={key}>{n}</Fragment>;
  switch (n.t) {
    case "br":
      return <br key={key} />;
    case "code":
      return (
        <code
          key={key}
          className="rounded bg-muted px-1 py-0.5 font-mono text-xs"
        >
          {n.text}
        </code>
      );
    case "strong":
      return (
        <strong key={key} className="font-semibold">
          {inlines(n.children)}
        </strong>
      );
    case "em":
      return <em key={key}>{inlines(n.children)}</em>;
    case "del":
      return <del key={key}>{inlines(n.children)}</del>;
    case "link":
      return n.href ? (
        <a
          key={key}
          href={n.href}
          target="_blank"
          rel="noopener noreferrer"
          className="underline underline-offset-4"
        >
          {inlines(n.children)}
        </a>
      ) : (
        <Fragment key={key}>{inlines(n.children)}</Fragment>
      );
  }
}
