// One item's wide artwork across the page with its title over it: a media page's hero
// (docs/ui.md §10.2).
import { cn, FOCUS_RING } from "@shelter/sdk";
import type { ReactNode } from "react";
import { useImageUrl } from "../routes";
import type { MediaItem } from "../types.gen";

/** What the image route scales the backdrop to: the page's widest column. */
const PIXELS = 1280;

export interface MediaHeroProps {
  item: MediaItem;
  /** Makes the hero a button that reports its item. Without it, the hero heads its page
   * and the title is the page's heading. */
  onSelect?(item: MediaItem): void;
  /** Drawn under the subtitle: a plugin's own marks (U20). */
  children?: ReactNode;
}

export function MediaHero({ item, onSelect, children }: MediaHeroProps) {
  const src = useImageUrl(item.source, item.backdrop ?? item.image, PIXELS);
  const Title = onSelect ? "span" : "h1";
  const body = (
    <>
      {src ? (
        <img
          src={src}
          alt=""
          className="absolute left-0 top-0 h-full w-full object-cover"
        />
      ) : null}
      <span className="absolute inset-x-0 bottom-0 h-full bg-linear-to-t from-background via-background/60 to-transparent" />
      <span className="relative flex w-full min-w-0 flex-col gap-1 p-4 md:p-6">
        <Title className="truncate text-2xl font-semibold">{item.title}</Title>
        {item.subtitle ? (
          <span className="truncate text-sm text-muted-foreground">
            {item.subtitle}
          </span>
        ) : null}
        {children}
      </span>
    </>
  );
  const box =
    "relative flex aspect-video w-full min-w-0 shrink-0 items-end overflow-hidden rounded-xl bg-muted text-left md:aspect-4/1";
  return onSelect ? (
    <button
      type="button"
      onClick={() => onSelect(item)}
      className={cn(box, FOCUS_RING)}
    >
      {body}
    </button>
  ) : (
    <div className={box}>{body}</div>
  );
}
