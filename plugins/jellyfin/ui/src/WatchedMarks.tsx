import { cn } from "@shelter/sdk";
import { CheckIcon } from "@phosphor-icons/react";
import { useT } from "./i18n";
import type { MediaItem } from "./types.gen";

function progressOf(item: MediaItem): number | null {
  if (!item.resume || !item.duration) return null;
  return Math.min(1, item.resume / item.duration);
}

const hasMarks = (item: MediaItem) =>
  !!item.played || progressOf(item) !== null;

export function WatchedMarks({
  item,
  place = "art",
}: {
  item: MediaItem;
  place?: "art" | "hero";
}) {
  const t = useT();
  if (!hasMarks(item)) return null;
  const progress = progressOf(item);
  const art = place === "art";
  return (
    <>
      {item.played ? (
        <span
          role="img"
          aria-label={t("jf.watched")}
          className={cn(
            "flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground",
            art ? "absolute right-1 top-1" : "mt-2",
          )}
        >
          <CheckIcon className="h-3 w-3" aria-hidden />
        </span>
      ) : null}
      {progress !== null ? (
        // No value, as the registry's Progress gives none: a value would join the tile's name.
        // Inset from the art's rounded edge and over a track, so it reads at a card's size.
        <span
          role="progressbar"
          aria-label={t("jf.progress")}
          aria-valuemin={0}
          aria-valuemax={100}
          className={cn(
            "block h-1 overflow-hidden rounded-full bg-background/70",
            art ? "absolute inset-x-1.5 bottom-1.5" : "mt-2 w-full max-w-xs",
          )}
        >
          <span
            className="block h-full w-full rounded-full bg-primary transition-all"
            style={{ transform: `translateX(-${100 - progress * 100}%)` }}
          />
        </span>
      ) : null}
    </>
  );
}

export const marks = (item: MediaItem) =>
  hasMarks(item) ? <WatchedMarks item={item} /> : null;
