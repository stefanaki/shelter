// The rows of `MediaSearch`'s popover: one hit, and a list's first items as hits.
import { Badge, Skeleton } from "@shelter/sdk";
import { useSdkT } from "@shelter/sdk/i18n";
import { CommandItem } from "@shelter/sdk/ui/command";
import { useContext, useId } from "react";
import { useMediaT } from "../messages";
import type { MediaItem } from "../types.gen";
import { MediaArt } from "./MediaArt";
import { SearchDone } from "./MediaSearch";

/** One hit: small art, title, subtitle and kind. Choosing it reports its item. */
export function SearchHit({
  item,
  onSelect,
  kind,
}: {
  item: MediaItem;
  onSelect(item: MediaItem): void;
  kind?: string;
}) {
  const t = useMediaT();
  const done = useContext(SearchDone);
  const id = useId();
  return (
    <CommandItem
      value={item.id}
      onSelect={() => {
        done();
        onSelect(item);
      }}
      aria-describedby={id}
      className="gap-2.5"
    >
      <MediaArt item={item} size="xs" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate">{item.title}</span>
        {item.subtitle ? (
          <span className="truncate text-xs text-muted-foreground">
            {item.subtitle}
          </span>
        ) : null}
      </span>
      <Badge
        id={id}
        variant="outline"
        className="shrink-0 font-normal text-muted-foreground"
      >
        {kind ?? t(`media.kind.${item.kind}`)}
      </Badge>
    </CommandItem>
  );
}

/** A list's first `limit` items as hits; rows of skeletons while it loads, a line when it
 * found nothing. */
export function SearchHits({
  items,
  loading,
  limit = 6,
  onSelect,
}: {
  items: readonly MediaItem[];
  loading: boolean;
  limit?: number;
  onSelect(item: MediaItem): void;
}) {
  const t = useMediaT();
  const sdk = useSdkT();
  if (loading && items.length === 0) {
    return (
      <div
        role="status"
        aria-label={sdk("state.loading")}
        className="flex flex-col gap-1"
      >
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="flex items-center gap-2.5 px-2 py-1.5">
            <Skeleton className="size-9 rounded-md" />
            <span className="flex flex-1 flex-col gap-1.5">
              <Skeleton className="h-3.5 w-2/3" />
              <Skeleton className="h-3 w-1/3" />
            </span>
          </div>
        ))}
      </div>
    );
  }
  if (items.length === 0)
    return (
      <p className="px-2 py-3 text-sm text-muted-foreground">
        {t("media.noHits")}
      </p>
    );
  return items
    .slice(0, limit)
    .map((item) => <SearchHit key={item.id} item={item} onSelect={onSelect} />);
}
