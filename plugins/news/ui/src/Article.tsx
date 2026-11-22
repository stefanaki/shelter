// Headlines as links: a card's compact rows, and the page's and the detail's full rows. A
// row always has a picture slot, so titles line up; an opened headline is dimmed, a new one
// has a dot.
import { cn, FOCUS_RING, useNow } from "@shelter/sdk";
import { useState, type ReactNode } from "react";
import { useT, type Translate } from "./i18n";
import { markRead, type Marks } from "./seen";
import type { Article } from "./types.gen";

// A source keeps its tile's colour: one of the chart tokens, by its name.
const TILE_TONES = [
  "bg-chart-1/15 text-chart-1",
  "bg-chart-2/15 text-chart-2",
  "bg-chart-3/15 text-chart-3",
  "bg-chart-4/15 text-chart-4",
  "bg-chart-5/15 text-chart-5",
];

function toneOf(source: string): string {
  let hash = 0;
  for (const c of source) hash = (hash * 31 + c.codePointAt(0)!) >>> 0;
  return TILE_TONES[hash % TILE_TONES.length]!;
}

/** How long ago `published` (unix seconds) was, at `now` (ms). */
function age(published: number | null | undefined, now: number, t: Translate): string {
  if (published == null) return "";
  const mins = Math.floor((now / 1000 - published) / 60);
  if (mins < 1) return t("time.now");
  if (mins < 60) return t("time.minutes", { n: mins });
  const hours = Math.floor(mins / 60);
  if (hours < 48) return t("time.hours", { n: hours });
  return t("time.days", { n: Math.floor(hours / 24) });
}

/** The article's picture; without one, or when it fails to load, its source's initial. */
function Thumb({ article, className }: { article: Article; className: string }) {
  const [failed, setFailed] = useState(false);
  if (!article.image || failed) {
    return (
      <span aria-hidden data-tile className={cn("flex shrink-0 items-center justify-center rounded-md font-semibold", toneOf(article.source), className)}>
        {Array.from(article.source)[0]?.toLocaleUpperCase()}
      </span>
    );
  }
  return (
    <img
      src={article.image}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={cn("shrink-0 rounded-md bg-muted object-cover", className)}
    />
  );
}

/** Opens the article in a new tab, telling it nothing of the hub, and records it as read. */
function ArticleLink({ article, read, className, children }: { article: Article; read: boolean; className: string; children: ReactNode }) {
  return (
    <a
      href={article.link}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => markRead(article.link)}
      onAuxClick={(e) => e.button === 1 && markRead(article.link)} // a middle click opens it; a right click does not
      data-read={read || undefined}
      className={cn("group flex min-w-0 rounded-md", FOCUS_RING, className)}
    >
      {children}
    </a>
  );
}

function Title({ article, read, className }: { article: Article; read: boolean; className?: string }) {
  return (
    <span className={cn("line-clamp-2 text-sm font-medium leading-snug group-hover:underline", read && "font-normal text-muted-foreground", className)}>
      {article.title}
    </span>
  );
}

function Meta({ article, fresh, now }: { article: Article; fresh: boolean; now: number }) {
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

/** A card's rows: the title on two lines at most, the source and age; the picture slot when
 * `images`. */
export function Headlines({ items, images, marks }: { items: Article[]; images: boolean; marks: Marks }) {
  const now = useNow(60_000).getTime();
  return (
    <ul className="flex min-w-0 flex-col gap-2">
      {items.map((a) => {
        const read = marks.read.has(a.link);
        return (
          <li key={a.link}>
            <ArticleLink article={a} read={read} className="items-start gap-3">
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
  );
}

/** The page's and the detail's rows: the image, title, source, age and two lines of summary. */
export function ArticleList({ items, marks }: { items: Article[]; marks: Marks }) {
  const now = useNow(60_000).getTime();
  return (
    <ul className="flex min-w-0 flex-col divide-y divide-border">
      {items.map((a) => {
        const read = marks.read.has(a.link);
        return (
          <li key={a.link} className="py-3 first:pt-0 last:pb-0">
            <ArticleLink article={a} read={read} className="items-start gap-3 md:gap-4">
              <Thumb article={a} className="aspect-video w-24 text-xl md:w-40" />
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <Title article={a} read={read} className="md:text-base" />
                <Meta article={a} fresh={marks.fresh.has(a.link)} now={now} />
                {a.summary && <span className="line-clamp-2 text-sm text-muted-foreground">{a.summary}</span>}
              </span>
            </ArticleLink>
          </li>
        );
      })}
    </ul>
  );
}
