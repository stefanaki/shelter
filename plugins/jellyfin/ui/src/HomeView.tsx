import {
  clock,
  MediaHero,
  MediaHeroSkeleton,
  MediaRow,
  MediaRowSkeleton,
  useMediaHome,
} from "@shelter/media";
import {
  Button,
  EmptyState,
  ErrorState,
  Stack,
  usePageRoute,
} from "@shelter/sdk";
import { FilmStripIcon, InfoIcon, PlayIcon } from "@phosphor-icons/react";
import { useT } from "./i18n";
import { morePlace, useOpen, usePlay } from "./nav";
import type { MediaItem } from "./types.gen";
import { marks, WatchedMarks } from "./WatchedMarks";

export function HomeView({ source }: { source: string }) {
  const t = useT();
  const home = useMediaHome(source);
  const open = useOpen();
  const play = usePlay();
  const route = usePageRoute();
  if (home.error && !home.data)
    return <ErrorState message={home.error} onRetry={home.reload} />;
  if (!home.data) {
    return (
      <Stack gap={6}>
        <MediaHeroSkeleton />
        <MediaRowSkeleton />
        <MediaRowSkeleton shape="wide" tiles={4} />
      </Stack>
    );
  }
  if (home.data.length === 0)
    return <EmptyState icon={FilmStripIcon} title={t("jf.empty")} />;
  const hero = home.data.find((s) => s.id === "resume")?.items[0];
  return (
    <Stack gap={6}>
      {hero && (
        <MediaHero
          item={hero}
          actions={
            <>
              <HeroPlay item={hero} onPlay={play} />
              <Button variant="secondary" onClick={() => open(hero)}>
                <InfoIcon aria-hidden />
                {t("jf.moreInfo")}
              </Button>
            </>
          }
        >
          <WatchedMarks item={hero} place="hero" />
        </MediaHero>
      )}
      {home.data.map((s) => (
        <MediaRow
          key={s.id}
          title={s.title}
          items={s.items}
          onSelect={open}
          onPlay={play}
          overlay={marks}
          onMore={s.node ? () => route.navigate(morePlace(s.node!)) : undefined}
          bleed
        />
      ))}
    </Stack>
  );
}

/** The hero's main action: Resume where it was left, or Play. */
function HeroPlay({
  item,
  onPlay,
}: {
  item: MediaItem;
  onPlay: ((item: MediaItem) => void) | undefined;
}) {
  const t = useT();
  if (!item.playable) return null;
  return (
    <Button disabled={!onPlay} onClick={() => onPlay?.(item)}>
      <PlayIcon aria-hidden />
      {item.resume
        ? t("jf.resume", { time: clock(item.resume) })
        : t("jf.play")}
    </Button>
  );
}
