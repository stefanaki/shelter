// One item's wide artwork across the page with its title over it: a media page's hero
// (docs/ui.md §10.2). Fixed heights stand in for `aspect-ratio`, which the TV lacks (§3).
import type { MediaItem } from "../../api.gen";
import { cn } from "../../lib/utils";
import { imageUrl, progressOf } from "../../media/media";
import { useMediaT } from "../../media/messages";
import { Progress } from "../ui/progress";
import { FOCUS_RING, useTvFocus } from "./focus";

/** What the image route scales the backdrop to: the page's widest column. */
const PIXELS = 1280;

export interface MediaHeroProps {
  item: MediaItem;
  /** Makes the hero a button that reports its item. Without it, the hero heads its page
   * and the title is the page's heading. */
  onSelect?(item: MediaItem): void;
}

export function MediaHero({ item, onSelect }: MediaHeroProps) {
  const t = useMediaT();
  const focus = useTvFocus<HTMLButtonElement>({ disabled: !onSelect });
  const src = imageUrl(item.source, item.backdrop ?? item.image, PIXELS);
  const progress = progressOf(item);
  const Title = onSelect ? "span" : "h1";
  const body = (
    <>
      {src ? <img src={src} alt="" className="absolute left-0 top-0 h-full w-full object-cover" /> : null}
      <span className="absolute inset-x-0 bottom-0 h-full bg-gradient-to-t from-background via-background/60 to-transparent" />
      <span className="relative flex w-full min-w-0 flex-col gap-1 p-4 md:p-6">
        <Title className="truncate text-2xl font-semibold">{item.title}</Title>
        {item.subtitle ? <span className="truncate text-sm text-muted-foreground">{item.subtitle}</span> : null}
        {progress !== null ? (
          <Progress value={progress * 100} aria-label={t("media.progress")} className="mt-2 h-1 w-full max-w-xs bg-background/60" />
        ) : null}
      </span>
    </>
  );
  const box = "relative flex h-48 w-full min-w-0 shrink-0 items-end overflow-hidden rounded-xl bg-muted text-left md:h-72";
  return onSelect ? (
    <button ref={focus.ref} {...focus.focusProps} type="button" onClick={() => onSelect(item)} className={cn(box, FOCUS_RING)}>
      {body}
    </button>
  ) : (
    <div className={box}>{body}</div>
  );
}
