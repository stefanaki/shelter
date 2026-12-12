import type { ReactNode } from "react";
import { useImageUrl } from "../routes";
import type { MediaItem } from "../types.gen";

/** What the image route scales a backdrop to: a wide main column at its full width. */
const PIXELS = 1920;

export interface MediaHeroProps {
  item: MediaItem;
  /** The page's actions on the item, under its title: Resume or Play, More info. */
  actions?: ReactNode;
  /** Drawn under the subtitle: a plugin's own marks. */
  children?: ReactNode;
}

/** One item's wide artwork across the page, its title, marks and actions over it. The art
 * keeps its top: a backdrop's faces sit in its upper part, so a wide crop keeps them. */
export function MediaHero({ item, actions, children }: MediaHeroProps) {
  const src = useImageUrl(item.source, item.backdrop ?? item.image, PIXELS);
  return (
    <section
      aria-label={item.title}
      className="relative isolate flex aspect-4/3 w-full min-w-0 shrink-0 items-end overflow-hidden rounded-xl bg-muted sm:aspect-video md:aspect-21/9 md:max-h-120"
    >
      {src ? (
        <img
          src={src}
          alt=""
          className="absolute inset-0 -z-10 h-full w-full object-cover object-top"
        />
      ) : null}
      <span className="absolute inset-0 -z-10 bg-linear-to-t from-background via-background/50 to-transparent" />
      <span className="absolute inset-0 -z-10 hidden bg-linear-to-r from-background/80 via-background/30 to-transparent md:block" />
      <div className="flex w-full min-w-0 flex-col gap-1 p-4 md:max-w-2xl md:p-8">
        <h2 className="line-clamp-2 text-2xl font-semibold md:text-4xl">
          {item.title}
        </h2>
        {item.subtitle ? (
          <span className="truncate text-sm text-muted-foreground">
            {item.subtitle}
          </span>
        ) : null}
        {children}
        {actions ? (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {actions}
          </div>
        ) : null}
      </div>
    </section>
  );
}

/** An item detail's head over the item's wide artwork: the art reaches the main column's
 * edges, past the page's padding, and fades into the page at its top, at its foot and,
 * from `md`, at its start, where the text is. Without wide art, the head alone. */
export function MediaBackdrop({
  item,
  children,
}: {
  item: MediaItem;
  children: ReactNode;
}) {
  const src = useImageUrl(item.source, item.backdrop, PIXELS);
  if (!src)
    return <div className="flex min-w-0 flex-col gap-6">{children}</div>;
  return (
    // `-mx-4 md:-mx-6` mirrors `Page`'s padding (`p-4 md:p-6`), so the art reaches the
    // column's edges while the head inside keeps the page's inset.
    <div
      data-media-backdrop
      className="relative isolate -mx-4 flex min-w-0 flex-col justify-end gap-6 px-4 pt-16 md:-mx-6 md:min-h-96 md:px-6 md:pt-8"
    >
      <div
        aria-hidden
        className="absolute inset-x-0 top-0 -z-10 aspect-video overflow-hidden mask-t-from-80% md:aspect-auto md:h-full"
      >
        <img
          src={src}
          alt=""
          className="h-full w-full object-cover object-top"
        />
        <span className="absolute inset-0 bg-linear-to-t from-background via-background/70 to-background/10" />
        <span className="absolute inset-0 hidden bg-linear-to-r from-background/90 via-background/40 to-transparent md:block" />
      </div>
      {children}
    </div>
  );
}
