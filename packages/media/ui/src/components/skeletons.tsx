// What a media page draws while it loads (docs/ui.md §6): skeletons at the size of what comes,
// in place of `LoadingState`, so nothing moves when it arrives.
import { cn, Skeleton } from "@shelter/sdk";
import { useSdkT } from "@shelter/sdk/i18n";
import type { ReactNode } from "react";
import { ART_WIDTH, ASPECT, type ArtShape, type ArtSize } from "./MediaArt";

/** A tile's place, at its size, or its cell's width (`fill`). */
export function TileSkeleton({
  shape,
  size,
  fill,
}: {
  shape: ArtShape;
  size: ArtSize;
  fill?: boolean;
}) {
  return (
    <div
      aria-hidden
      className={cn(
        "flex shrink-0 flex-col gap-1.5",
        fill ? "w-full" : ART_WIDTH[shape][size],
      )}
    >
      <Skeleton className={cn("w-full rounded-lg", ASPECT[shape])} />
      <Skeleton className="h-3.5 w-4/5" />
      <Skeleton className="h-3 w-1/2" />
    </div>
  );
}

/** Says "Loading" to a screen reader, for skeletons it does not see. */
function Loading({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  const t = useSdkT();
  return (
    <div role="status" aria-label={t("state.loading")} className={className}>
      {children}
    </div>
  );
}

/** A shelf's place: its title's and its tiles'. */
export function MediaRowSkeleton({
  shape = "poster",
  size = "md",
  tiles = 8,
}: {
  shape?: ArtShape;
  size?: ArtSize;
  tiles?: number;
}) {
  return (
    <Loading className="flex min-w-0 flex-col gap-2 overflow-hidden">
      <Skeleton className="h-5 w-40" />
      <div className="flex gap-3 p-1 pb-4">
        {Array.from({ length: tiles }, (_, i) => (
          <TileSkeleton key={i} shape={shape} size={size} />
        ))}
      </div>
    </Loading>
  );
}

/** A hero's place, at `MediaHero`'s shape. */
export function MediaHeroSkeleton() {
  return (
    <Loading className="w-full min-w-0">
      <Skeleton className="aspect-video w-full rounded-xl md:aspect-4/1" />
    </Loading>
  );
}

/** An item's detail's place: its art beside its title, facts and overview. */
export function MediaDetailSkeleton({
  shape = "poster",
}: {
  shape?: ArtShape;
}) {
  return (
    <Loading className="flex min-w-0 flex-col gap-4 md:flex-row md:items-start">
      <Skeleton
        className={cn("rounded-lg", ASPECT[shape], ART_WIDTH[shape].lg)}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <Skeleton className="h-7 w-1/2" />
        <Skeleton className="h-4 w-1/3" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    </Loading>
  );
}
