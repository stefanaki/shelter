// Headlines as links: a card's compact rows, and the page's and the detail's full rows. A
// row always has a picture slot, so titles line up; an opened headline is dimmed, a new one
// has a dot. A plain click opens the headline's sheet; a click with a modifier key or the
// middle button opens the article.
import { cn, FOCUS_RING, useNow } from "@shelter/sdk";
import { useState, type MouseEvent, type ReactNode } from "react";
import { ArticleSheet } from "./ArticleSheet";
import { useT } from "./i18n";
import { age, Thumb } from "./parts";
import { markRead, type Marks } from "./seen";
import type { Article } from "./types.gen";

/** A headline: a plain click calls `onOpen`; otherwise the article opens in a new tab,
 * telling it nothing of the hub. Either way it is read. */
function ArticleLink({
  article,
  read,
  onOpen,
  className,
  children,
}: {
  article: Article;
  read: boolean;
  onOpen(): void;
  className: string;
  children: ReactNode;
}) {
  const click = (e: MouseEvent) => {
    markRead(article.link);
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)
      return;
    e.preventDefault();
    onOpen();
  };
  return (
    <a
      href={article.link}
      target="_blank"
      rel="noopener noreferrer"
      aria-haspopup="dialog"
      onClick={click}
      onAuxClick={(e) => e.button === 1 && markRead(article.link)} // a middle click opens it; a right click does not
      data-read={read || undefined}
      className={cn("group flex min-w-0 rounded-md", FOCUS_RING, className)}
    >
      {children}
    </a>
  );
}

function Title({
  article,
  read,
  className,
}: {
  article: Article;
  read: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "line-clamp-2 text-sm font-medium leading-snug group-hover:underline",
        read && "font-normal text-muted-foreground",
        className,
      )}
    >
      {article.title}
    </span>
  );
}

function Meta({
  article,
  fresh,
  now,
}: {
  article: Article;
  fresh: boolean;
  now: number;
}) {
  const t = useT();
  const when = age(article.published, now, t);
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
      {fresh && (
        <span data-new className="size-1.5 shrink-0 rounded-full bg-on">
          <span className="sr-only">{t("news.new")}</span>
        </span>
      )}
      <span className="truncate">
        {article.source}
        {when && ` · ${when}`}
      </span>
    </span>
  );
}

/** A card's first `rows` rows: the title on two lines at most, the source and age; the
 * picture slot when `images`. Its sheet steps through all `items`. */
export function Headlines({
  items,
  rows,
  images,
  marks,
}: {
  items: Article[];
  rows: number;
  images: boolean;
  marks: Marks;
}) {
  const now = useNow(60_000).getTime();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      <ArticleSheet items={items} open={open} onOpen={setOpen} />
      <ul className="flex min-w-0 flex-col gap-2">
        {items.slice(0, rows).map((a) => {
          const read = marks.read.has(a.link);
          return (
            <li key={a.link}>
              <ArticleLink
                article={a}
                read={read}
                onOpen={() => setOpen(a.link)}
                className="items-start gap-3"
              >
                {images && <Thumb article={a} className="size-12 text-base" />}
                <span className="min-w-0 flex-1">
                  <Title article={a} read={read} />
                  <Meta article={a} fresh={marks.fresh.has(a.link)} now={now} />
                </span>
              </ArticleLink>
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** The page's and the detail's rows: the picture slot, title, source, age and two lines of
 * summary. */
export function ArticleList({
  items,
  marks,
}: {
  items: Article[];
  marks: Marks;
}) {
  const now = useNow(60_000).getTime();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      <ArticleSheet items={items} open={open} onOpen={setOpen} />
      <ul className="flex min-w-0 flex-col divide-y divide-border">
        {items.map((a) => {
          const read = marks.read.has(a.link);
          return (
            <li key={a.link} className="py-3 first:pt-0 last:pb-0">
              <ArticleLink
                article={a}
                read={read}
                onOpen={() => setOpen(a.link)}
                className="items-start gap-3 md:gap-4"
              >
                <Thumb
                  article={a}
                  className="aspect-video w-24 text-xl md:w-40"
                />
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <Title article={a} read={read} className="md:text-base" />
                  <Meta article={a} fresh={marks.fresh.has(a.link)} now={now} />
                  {a.summary && (
                    <span className="line-clamp-2 text-sm text-muted-foreground">
                      {a.summary}
                    </span>
                  )}
                </span>
              </ArticleLink>
            </li>
          );
        })}
      </ul>
    </>
  );
}
