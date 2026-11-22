// Headlines as links: a card's compact rows, and the page's and the detail's full rows.
import { cn, FOCUS_RING, useNow } from "@shelter/sdk";
import { useState, type ReactNode } from "react";
import { useT, type Translate } from "./i18n";
import type { Article } from "./types.gen";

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

/** The article's picture; none when it has no image or the image fails to load. */
function Thumb({ src, className }: { src: string | null | undefined; className: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return null;
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={cn("shrink-0 rounded-md bg-muted object-cover", className)}
    />
  );
}

/** Opens the article in a new tab, telling it nothing of the hub. */
function ArticleLink({ article, className, children }: { article: Article; className: string; children: ReactNode }) {
  return (
    <a href={article.link} target="_blank" rel="noopener noreferrer" className={cn("group flex min-w-0 rounded-md", FOCUS_RING, className)}>
      {children}
    </a>
  );
}

function Meta({ article, now }: { article: Article; now: number }) {
  const t = useT();
  const when = age(article.published, now, t);
  return (
    <span className="block truncate text-xs text-muted-foreground">
      {article.source}
      {when && ` · ${when}`}
    </span>
  );
}

/** A card's rows: the title on two lines at most, the source and age; the image when `images`. */
export function Headlines({ items, images }: { items: Article[]; images: boolean }) {
  const now = useNow(60_000).getTime();
  return (
    <ul className="flex min-w-0 flex-col gap-2">
      {items.map((a) => (
        <li key={a.link}>
          <ArticleLink article={a} className="items-start gap-3">
            {images && <Thumb src={a.image} className="size-12" />}
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 text-sm font-medium leading-snug group-hover:underline">{a.title}</span>
              <Meta article={a} now={now} />
            </span>
          </ArticleLink>
        </li>
      ))}
    </ul>
  );
}

/** The page's and the detail's rows: the image, title, source, age and two lines of summary. */
export function ArticleList({ items }: { items: Article[] }) {
  const now = useNow(60_000).getTime();
  return (
    <ul className="flex min-w-0 flex-col divide-y divide-border">
      {items.map((a) => (
        <li key={a.link} className="py-3 first:pt-0 last:pb-0">
          <ArticleLink article={a} className="items-start gap-3 md:gap-4">
            <Thumb src={a.image} className="aspect-video w-24 md:w-40" />
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="line-clamp-2 text-sm font-medium leading-snug group-hover:underline md:text-base">{a.title}</span>
              <Meta article={a} now={now} />
              {a.summary && <span className="line-clamp-2 text-sm text-muted-foreground">{a.summary}</span>}
            </span>
          </ArticleLink>
        </li>
      ))}
    </ul>
  );
}
