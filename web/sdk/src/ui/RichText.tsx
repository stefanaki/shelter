// Markdown drawn as rich text (core/markdown.ts): the assistant's replies, plugin Markdown.
import { Fragment, useMemo, type ReactNode } from "react";
import { parseMarkdown, type Block, type Inline } from "./markdown";

export function RichText({ source, className }: { source: string; className?: string }) {
  const blocks = useMemo(() => parseMarkdown(source), [source]);
  return <div className={className ? `rich ${className}` : "rich"}>{blocks.map(block)}</div>;
}

const HEADINGS = ["h3", "h3", "h4", "h5", "h6", "h6"] as const;

function block(b: Block, key: number): ReactNode {
  switch (b.t) {
    case "p":
      return <p key={key}>{inlines(b.inline)}</p>;
    case "h": {
      const Tag = HEADINGS[b.level - 1] ?? "h6";
      return <Tag key={key}>{inlines(b.inline)}</Tag>;
    }
    case "code":
      return (
        <pre key={key}>
          <code>{b.text}</code>
        </pre>
      );
    case "list": {
      const items = b.items.map((item, i) => <li key={i}>{item.map(block)}</li>);
      return b.ordered ? (
        <ol key={key} start={b.start === 1 ? undefined : b.start}>
          {items}
        </ol>
      ) : (
        <ul key={key}>{items}</ul>
      );
    }
    case "quote":
      return <blockquote key={key}>{b.blocks.map(block)}</blockquote>;
    case "hr":
      return <hr key={key} />;
    case "table":
      return (
        <div key={key} className="rich-table">
          <table>
            <thead>
              <tr>
                {b.head.map((cell, i) => (
                  <th key={i} style={{ textAlign: b.align[i] ?? undefined }}>
                    {inlines(cell)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {b.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, i) => (
                    <td key={i} style={{ textAlign: b.align[i] ?? undefined }}>
                      {inlines(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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
      return <code key={key}>{n.text}</code>;
    case "strong":
      return <strong key={key}>{inlines(n.children)}</strong>;
    case "em":
      return <em key={key}>{inlines(n.children)}</em>;
    case "del":
      return <del key={key}>{inlines(n.children)}</del>;
    case "link":
      return n.href ? (
        <a key={key} href={n.href} target="_blank" rel="noopener noreferrer">
          {inlines(n.children)}
        </a>
      ) : (
        <Fragment key={key}>{inlines(n.children)}</Fragment>
      );
  }
}
