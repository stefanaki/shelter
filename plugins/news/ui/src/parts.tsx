// What a row and a headline's sheet share: the picture slot and the age.
import { cn } from "@shelter/sdk";
import { useState } from "react";
import type { Translate } from "./i18n";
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
export function age(
  published: number | null | undefined,
  now: number,
  t: Translate,
): string {
  if (published == null) return "";
  const mins = Math.floor((now / 1000 - published) / 60);
  if (mins < 1) return t("time.now");
  if (mins < 60) return t("time.minutes", { n: mins });
  const hours = Math.floor(mins / 60);
  if (hours < 48) return t("time.hours", { n: hours });
  return t("time.days", { n: Math.floor(hours / 24) });
}

/** The article's picture; without one, or when it fails to load, its source's initial. */
export function Thumb({
  article,
  className,
}: {
  article: Article;
  className: string;
}) {
  const [failed, setFailed] = useState(false);
  if (!article.image || failed) {
    return (
      <span
        aria-hidden
        data-tile
        className={cn(
          "flex shrink-0 items-center justify-center rounded-md font-semibold",
          toneOf(article.source),
          className,
        )}
      >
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
