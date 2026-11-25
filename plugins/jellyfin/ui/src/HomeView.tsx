// The library's Home: the first item to go on with as a hero, then the shelves, with
// skeletons in their place while they load.
import {
  MediaHero,
  MediaHeroSkeleton,
  MediaRow,
  MediaRowSkeleton,
  useMediaHome,
} from "@shelter/media";
import { EmptyState, ErrorState, Stack, usePageRoute } from "@shelter/sdk";
import { FilmStripIcon } from "@phosphor-icons/react";
import { useT } from "./i18n";
import { morePlace, useOpen } from "./nav";
import { marks, WatchedMarks } from "./WatchedMarks";

export function HomeView({ source }: { source: string }) {
  const t = useT();
  const home = useMediaHome(source);
  const open = useOpen();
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
        <MediaHero item={hero} onSelect={open}>
          <WatchedMarks item={hero} place="hero" />
        </MediaHero>
      )}
      {home.data.map((s) => (
        <MediaRow
          key={s.id}
          title={s.title}
          items={s.items}
          onSelect={open}
          overlay={marks}
          onMore={s.node ? () => route.navigate(morePlace(s.node!)) : undefined}
        />
      ))}
    </Stack>
  );
}
