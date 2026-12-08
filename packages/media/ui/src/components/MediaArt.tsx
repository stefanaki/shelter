// A media item's artwork through the media connection's image route, at a fixed width by
// shape: posters for films and series, squares for music, wide frames for episodes and
// backdrops. Without a running media connection it draws the item kind's icon.
import {
  DiscIcon,
  FilmSlateIcon,
  FilmStripIcon,
  FolderIcon,
  MicrophoneIcon,
  MusicNotesIcon,
  PlaylistIcon,
  TelevisionIcon,
  UserIcon,
  type Icon as IconType,
} from "@phosphor-icons/react";
import { cn } from "@shelter/sdk";
import type { ReactNode } from "react";
import { useImageUrl } from "../routes";
import type { MediaItem } from "../types.gen";

export type ArtShape = "poster" | "square" | "wide";
/** `xs` is a search hit's. */
export type ArtSize = "xs" | "sm" | "md" | "lg";

export const ASPECT: Record<ArtShape, string> = {
  poster: "aspect-2/3",
  square: "aspect-square",
  wide: "aspect-video",
};
/** The art's width, for a tile's text to keep to. */
export const ART_WIDTH: Record<ArtShape, Record<ArtSize, string>> = {
  poster: { xs: "w-7", sm: "w-16", md: "w-24", lg: "w-32" },
  square: { xs: "w-9", sm: "w-12", md: "w-28", lg: "w-40" },
  wide: { xs: "w-16", sm: "w-36", md: "w-64", lg: "w-80" },
};
/** The width the image route scales to: twice the box's width at 16px a rem. */
const PIXELS: Record<ArtShape, Record<ArtSize, number>> = {
  poster: { xs: 56, sm: 128, md: 192, lg: 256 },
  square: { xs: 72, sm: 96, md: 224, lg: 320 },
  wide: { xs: 128, sm: 288, md: 512, lg: 640 },
};

const KIND_ICON: Partial<Record<MediaItem["kind"], IconType>> = {
  movie: FilmStripIcon,
  series: TelevisionIcon,
  season: TelevisionIcon,
  episode: FilmSlateIcon,
  video: FilmSlateIcon,
  folder: FolderIcon,
  collection: FolderIcon,
  album: DiscIcon,
  playlist: PlaylistIcon,
  artist: UserIcon,
  podcast: MicrophoneIcon,
};

/** The shape that suits an item's kind. */
export function shapeOf(kind: MediaItem["kind"]): ArtShape {
  if (kind === "movie" || kind === "series" || kind === "season")
    return "poster";
  if (kind === "episode" || kind === "video") return "wide";
  return "square";
}

export interface MediaArtProps {
  item: MediaItem;
  shape?: ArtShape;
  size?: ArtSize;
  /** Draw the item's wide artwork (`backdrop`), else its image. */
  backdrop?: boolean;
  /** Drawn in a layer the size of the artwork, over it: a plugin's own marks (U20). */
  overlay?: ReactNode;
  /** Take the parent's width, as a grid's cell, in place of the size's; the size still
   * sets the image's resolution. */
  fill?: boolean;
}

export function MediaArt({
  item,
  shape = shapeOf(item.kind),
  size = "md",
  backdrop,
  overlay,
  fill,
}: MediaArtProps) {
  const ref = backdrop ? (item.backdrop ?? item.image) : item.image;
  // A grid's cell grows up to twice the size's width before another column fits.
  const src = useImageUrl(
    item.source,
    ref,
    PIXELS[shape][size] * (fill ? 2 : 1),
  );
  const Fallback = KIND_ICON[item.kind] ?? MusicNotesIcon;
  return (
    <div
      className={cn(
        "relative flex shrink-0 items-center justify-center overflow-hidden bg-muted text-muted-foreground",
        size === "sm" || size === "xs" ? "rounded-md" : "rounded-lg",
        ASPECT[shape],
        fill ? "w-full" : ART_WIDTH[shape][size],
      )}
    >
      {src ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          className="h-full w-full object-cover"
        />
      ) : (
        <Fallback
          className={
            size === "xs" ? "h-4 w-4" : size === "sm" ? "h-5 w-5" : "h-8 w-8"
          }
          aria-hidden
        />
      )}
      {overlay ? <div className="absolute inset-0">{overlay}</div> : null}
    </div>
  );
}
