// One item's detail (docs/ui.md §10.2), under the way to it and a Back to its parent: a film
// or an episode with Resume and From the start; a series or a season with its next episode
// and its episodes by season; a collection with its contents. Each can be marked watched.
import {
  clock,
  media,
  MediaArt,
  MediaDetailSkeleton,
  MediaGrid,
  shapeOf,
  useMediaDetail,
} from "@shelter/media";
import {
  Button,
  EmptyState,
  ErrorState,
  Inline,
  PageHeader,
  Section,
  Stack,
  Text,
  usePageRoute,
} from "@shelter/sdk";
import {
  ArrowCounterClockwiseIcon,
  CheckIcon,
  FilmStripIcon,
  PlayIcon,
} from "@phosphor-icons/react";
import { useEffect } from "react";
import { useT, type Translate } from "./i18n";
import { jellyfin } from "./operations";
import { crumbsOf, isLibrary, placeOf, useOpen } from "./nav";
import { episodeCode, Seasons } from "./Seasons";
import type { MediaDetail, MediaItem, MediaSection } from "./types.gen";
import { marks } from "./WatchedMarks";

const PEOPLE = 12;
const isSeason = (s: MediaSection) =>
  s.id.startsWith("season:") || s.id === "episodes";

export function ItemView({
  source,
  item,
  season,
  player,
  onLibrary,
}: {
  source: string;
  item: string;
  /** The season shown, by its section's id; else the one with the next episode. */
  season: string | null;
  player: string | null;
  /** Names the library the item is in, once its detail has come. */
  onLibrary(item: string, library: string): void;
}) {
  const t = useT();
  const detail = useMediaDetail(source, item);
  const route = usePageRoute();
  const library = detail.data?.parents?.find((p) => isLibrary(p.id))?.id;
  useEffect(() => {
    if (library) onLibrary(item, library);
  }, [item, library, onLibrary]);
  if (!detail.data) {
    if (!detail.error) return <MediaDetailSkeleton />;
    return (
      <Stack gap={4}>
        <PageHeader title={t("jf.details")} back={[]} />
        <ErrorState message={detail.error} onRetry={detail.reload} />
      </Stack>
    );
  }
  const d = detail.data;
  const parents = d.parents ?? [];
  const play = (what: MediaItem, resume: boolean) => {
    if (player)
      void media
        .call(player, "media.player.play", { item: what.id, resume })
        .catch(() => undefined);
  };
  const setPlayed = (what: MediaItem, played: boolean) =>
    void jellyfin
      .call(source, "jellyfin.library.set_played", { item: what.id, played })
      .then(detail.reload, () => undefined);
  const seasons = (d.sections ?? []).filter(isSeason);
  const nextUp = d.sections?.find((s) => s.id === "nextup")?.items[0];
  const contents = d.sections?.find((s) => s.id === "contents");
  const line = facts(d, t);
  return (
    <Stack gap={6}>
      <PageHeader
        title={d.item.title}
        crumbs={crumbsOf(parents, d.item)}
        back={parents.length ? placeOf(parents[parents.length - 1]!) : []}
      />
      <div className="flex min-w-0 flex-col gap-4 md:flex-row md:items-start md:gap-6">
        <MediaArt
          item={d.item}
          shape={shapeOf(d.item.kind)}
          size="lg"
          overlay={marks(d.item)}
        />
        <Stack gap={4} className="min-w-0 flex-1">
          {line && <Text role="muted">{line}</Text>}
          <Inline gap={2} wrap>
            {d.item.playable && (
              <PlayButtons item={d.item} player={player} onPlay={play} />
            )}
            {nextUp && (
              <Button disabled={!player} onClick={() => play(nextUp, true)}>
                <PlayIcon aria-hidden />
                {t("jf.playEpisode", {
                  episode: episodeCode(nextUp) ?? nextUp.title,
                })}
              </Button>
            )}
            {d.item.kind !== "collection" && (
              <Button
                variant="outline"
                onClick={() => setPlayed(d.item, !d.item.played)}
              >
                <CheckIcon aria-hidden />
                {d.item.played ? t("jf.markUnwatched") : t("jf.markWatched")}
              </Button>
            )}
          </Inline>
          {d.overview && <Text role="body">{d.overview}</Text>}
          {d.people && d.people.length > 0 && (
            <Text role="muted">
              {d.people
                .slice(0, PEOPLE)
                .map((p) => (p.role ? `${p.name} (${p.role})` : p.name))
                .join(" · ")}
            </Text>
          )}
        </Stack>
      </div>
      {seasons.length > 0 && (
        <Seasons
          seasons={seasons}
          shown={season}
          nextUp={nextUp}
          player={player}
          onShow={(s) => route.replace(["item", item, s])}
          onPlay={(episode) => play(episode, true)}
        />
      )}
      {contents && <Contents section={contents} />}
    </Stack>
  );
}

/** An episode's code, year, length, age rating, rating and genres, on one line. */
function facts(d: MediaDetail, t: Translate): string {
  const length = d.item.duration ? runtime(d.item.duration, t) : null;
  const rating = d.rating != null ? t("jf.rating", { rating: d.rating }) : null;
  const shown = [
    episodeCode(d.item),
    d.year,
    length,
    d.age_rating,
    rating,
    (d.genres ?? []).join(", "),
  ];
  return shown
    .filter((x) => x !== null && x !== undefined && x !== "")
    .join(" · ");
}

function runtime(seconds: number, t: Translate): string {
  const minutes = Math.round(seconds / 60);
  const h = Math.floor(minutes / 60);
  return h
    ? t("jf.hours", { h, m: minutes % 60 })
    : t("jf.minutes", { m: minutes });
}

function PlayButtons({
  item,
  player,
  onPlay,
}: {
  item: MediaItem;
  player: string | null;
  onPlay(item: MediaItem, resume: boolean): void;
}) {
  const t = useT();
  if (!item.resume) {
    return (
      <Button disabled={!player} onClick={() => onPlay(item, false)}>
        <PlayIcon aria-hidden />
        {t("jf.play")}
      </Button>
    );
  }
  return (
    <>
      <Button disabled={!player} onClick={() => onPlay(item, true)}>
        <PlayIcon aria-hidden />
        {t("jf.resume", { time: clock(item.resume) })}
      </Button>
      <Button
        variant="secondary"
        disabled={!player}
        onClick={() => onPlay(item, false)}
      >
        <ArrowCounterClockwiseIcon aria-hidden />
        {t("jf.fromStart")}
      </Button>
    </>
  );
}

function Contents({ section }: { section: MediaSection }) {
  const t = useT();
  const open = useOpen();
  const route = usePageRoute();
  if (section.items.length === 0)
    return <EmptyState icon={FilmStripIcon} title={t("jf.empty")} />;
  return (
    // Untitled: the section is the collection's contents, and the page already names it.
    <Section
      actions={
        section.node ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => route.navigate(["browse", section.node!])}
          >
            {t("jf.seeAll")}
          </Button>
        ) : undefined
      }
    >
      <MediaGrid items={section.items} onSelect={open} overlay={marks} />
    </Section>
  );
}
