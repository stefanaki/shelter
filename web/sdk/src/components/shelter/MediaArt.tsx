// A media item's artwork through the hub's image route, at a fixed size by shape: posters
// for films and series, squares for music, wide frames for episodes and backdrops. Fixed
// sizes stand in for `aspect-ratio`, which the TV lacks (docs/ui.md §3).
import { Check, Disc, FilmSlate, FilmStrip, Folder, Microphone, MusicNotes, Playlist, Television, User, type Icon as IconType } from "@phosphor-icons/react";
import type { MediaItem } from "../../api.gen";
import { cn } from "../../lib/utils";
import { imageUrl, progressOf } from "../../media/media";
import { useMediaT } from "../../media/messages";
import { Progress } from "../ui/progress";

export type ArtShape = "poster" | "square" | "wide";
export type ArtSize = "sm" | "md" | "lg";

const HEIGHT: Record<ArtShape, Record<ArtSize, string>> = {
  poster: { sm: "h-24", md: "h-36", lg: "h-48" },
  square: { sm: "h-12", md: "h-28", lg: "h-40" },
  wide: { sm: "h-20", md: "h-36", lg: "h-44" },
};
/** The art's width, for a tile's text to keep to. */
export const ART_WIDTH: Record<ArtShape, Record<ArtSize, string>> = {
  poster: { sm: "w-16", md: "w-24", lg: "w-32" },
  square: { sm: "w-12", md: "w-28", lg: "w-40" },
  wide: { sm: "w-36", md: "w-64", lg: "w-80" },
};
/** The width the image route scales to: twice the box's width at 16px a rem. */
const PIXELS: Record<ArtShape, Record<ArtSize, number>> = {
  poster: { sm: 128, md: 192, lg: 256 },
  square: { sm: 96, md: 224, lg: 320 },
  wide: { sm: 288, md: 512, lg: 640 },
};

const KIND_ICON: Partial<Record<MediaItem["kind"], IconType>> = {
  movie: FilmStrip,
  series: Television,
  season: Television,
  episode: FilmSlate,
  video: FilmSlate,
  folder: Folder,
  collection: Folder,
  album: Disc,
  playlist: Playlist,
  artist: User,
  podcast: Microphone,
};

/** The shape that suits an item's kind. */
export function shapeOf(kind: MediaItem["kind"]): ArtShape {
  if (kind === "movie" || kind === "series" || kind === "season") return "poster";
  if (kind === "episode" || kind === "video") return "wide";
  return "square";
}

export interface MediaArtProps {
  item: MediaItem;
  shape?: ArtShape;
  size?: ArtSize;
  /** Draw the item's wide artwork (`backdrop`), else its image. */
  backdrop?: boolean;
  /** Mark it played and show how far it is watched. */
  marks?: boolean;
}

export function MediaArt({ item, shape = shapeOf(item.kind), size = "md", backdrop, marks = true }: MediaArtProps) {
  const t = useMediaT();
  const ref = backdrop ? (item.backdrop ?? item.image) : item.image;
  const src = imageUrl(item.source, ref, PIXELS[shape][size]);
  const Fallback = KIND_ICON[item.kind] ?? MusicNotes;
  const progress = marks ? progressOf(item) : null;
  return (
    <div
      className={cn(
        "relative flex shrink-0 items-center justify-center overflow-hidden bg-muted text-muted-foreground",
        size === "sm" ? "rounded-md" : "rounded-lg",
        HEIGHT[shape][size],
        ART_WIDTH[shape][size],
      )}
    >
      {src ? (
        <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" />
      ) : (
        <Fallback className={size === "sm" ? "h-5 w-5" : "h-8 w-8"} aria-hidden />
      )}
      {marks && item.played ? (
        <span
          role="img"
          aria-label={t("media.played")}
          className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground"
        >
          <Check className="h-3 w-3" aria-hidden />
        </span>
      ) : null}
      {progress !== null ? (
        <Progress
          value={progress * 100}
          aria-label={t("media.progress")}
          className="absolute inset-x-0 bottom-0 h-1 rounded-none bg-background/60"
        />
      ) : null}
    </div>
  );
}
