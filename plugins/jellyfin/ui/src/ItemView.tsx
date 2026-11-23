// One item's detail (docs/ui.md §10.2): a film or an episode with Resume, From the start and
// where it plays; a series or a season with its next episode and its seasons as tabs; a
// collection with its contents. Each can be marked watched.
import {
  Badge,
  Button,
  clock,
  EmptyState,
  ErrorState,
  IconButton,
  Inline,
  List,
  ListRow,
  LoadingState,
  MediaGrid,
  MediaHero,
  PageHeader,
  PlayerPicker,
  Section,
  Stack,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Text,
  useAction,
  useMediaDetail,
  usePageRoute,
  usePlayerPick,
  type MediaDetail,
  type MediaItem,
  type MediaSection,
  type PlayerPickerProps,
} from "@shelter/sdk";
import { ArrowCounterClockwiseIcon, CheckIcon, FilmStripIcon, InfoIcon, PlayIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useT, type Translate } from "./i18n";
import { BackButton, useOpen } from "./nav";
import { marks, WatchedMarks } from "./WatchedMarks";

const PEOPLE = 12;
const isSeason = (s: MediaSection) => s.id.startsWith("season:") || s.id === "episodes";

export function ItemView({ source, item }: { source: string; item: string }) {
  const t = useT();
  const detail = useMediaDetail(source, item);
  const pick = usePlayerPick(source);
  const call = useAction();
  if (!detail.data) {
    return (
      <Stack gap={4}>
        <BackButton />
        {detail.error ? <ErrorState message={detail.error} onRetry={detail.reload} /> : <LoadingState />}
      </Stack>
    );
  }
  const d = detail.data;
  const play = (what: MediaItem, resume: boolean) => {
    if (pick.player) void call("media.play", { player: pick.player, item: what.id, resume }).catch(() => undefined);
  };
  const setPlayed = (what: MediaItem, played: boolean) =>
    void call("jellyfin.set_played", { source, item: what.id, played }).then(detail.reload, () => undefined);
  const seasons = (d.sections ?? []).filter(isSeason);
  const nextUp = d.sections?.find((s) => s.id === "nextup")?.items[0];
  const contents = d.sections?.find((s) => s.id === "contents");
  const playable = d.item.playable || seasons.length > 0;
  const line = facts(d, t);
  return (
    <Stack gap={6}>
      <Stack gap={4}>
        <BackButton />
        {d.item.backdrop ? (
          <>
            <MediaHero item={d.item}>
              <WatchedMarks item={d.item} place="hero" />
            </MediaHero>
            {line && <Text role="meta">{line}</Text>}
          </>
        ) : (
          <PageHeader title={d.item.title} description={line} />
        )}
        {d.overview && <Text role="body">{d.overview}</Text>}
      </Stack>
      {playable && <PlayerPicker {...pick} />}
      <Inline gap={2} wrap>
        {d.item.playable && <PlayButtons item={d.item} player={pick.player} onPlay={play} />}
        {nextUp && (
          <Button disabled={!pick.player} onClick={() => play(nextUp, true)}>
            <PlayIcon aria-hidden />
            {t("jf.playEpisode", { episode: nextUp.subtitle?.split(" · ")[0] ?? nextUp.title })}
          </Button>
        )}
        {d.item.kind !== "collection" && (
          <Button variant="outline" onClick={() => setPlayed(d.item, !d.item.played)}>
            <CheckIcon aria-hidden />
            {d.item.played ? t("jf.markUnwatched") : t("jf.markWatched")}
          </Button>
        )}
      </Inline>
      {seasons.length > 0 && <Seasons seasons={seasons} nextUp={nextUp} pick={pick} onPlay={play} />}
      {contents && <Contents section={contents} />}
      {d.people && d.people.length > 0 && (
        <Section title={t("jf.people")}>
          <Text role="muted">
            {d.people
              .slice(0, PEOPLE)
              .map((p) => (p.role ? `${p.name} (${p.role})` : p.name))
              .join(" · ")}
          </Text>
        </Section>
      )}
    </Stack>
  );
}

/** Year, length, age rating, rating and genres, on one line; the year only where the hero
 * does not show it already. */
function facts(d: MediaDetail, t: Translate): string {
  const year = d.item.backdrop && d.item.subtitle === String(d.year) ? null : d.year;
  const length = d.item.duration ? runtime(d.item.duration, t) : null;
  const rating = d.rating != null ? t("jf.rating", { rating: d.rating }) : null;
  const shown = [year, length, d.age_rating, rating, (d.genres ?? []).join(", ")];
  return shown.filter((x) => x !== null && x !== undefined && x !== "").join(" · ");
}

function runtime(seconds: number, t: Translate): string {
  const minutes = Math.round(seconds / 60);
  const h = Math.floor(minutes / 60);
  return h ? t("jf.hours", { h, m: minutes % 60 }) : t("jf.minutes", { m: minutes });
}

function PlayButtons({ item, player, onPlay }: { item: MediaItem; player: string | null; onPlay(item: MediaItem, resume: boolean): void }) {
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
      <Button variant="secondary" disabled={!player} onClick={() => onPlay(item, false)}>
        <ArrowCounterClockwiseIcon aria-hidden />
        {t("jf.fromStart")}
      </Button>
    </>
  );
}

function Seasons({
  seasons,
  nextUp,
  pick,
  onPlay,
}: {
  seasons: MediaSection[];
  nextUp: MediaItem | undefined;
  pick: PlayerPickerProps;
  onPlay(item: MediaItem, resume: boolean): void;
}) {
  const t = useT();
  const route = usePageRoute();
  const first = seasons.find((s) => s.items.some((e) => e.id === nextUp?.id)) ?? seasons[0]!;
  const [season, setSeason] = useState(first.id);
  return (
    <Section title={t("jf.seasons")}>
      <Tabs value={season} onValueChange={setSeason}>
        <TabsList>
          {seasons.map((s) => (
            <TabsTrigger key={s.id} value={s.id}>
              {s.title}
            </TabsTrigger>
          ))}
        </TabsList>
        {seasons.map((s) => (
          <TabsContent key={s.id} value={s.id}>
            <List label={s.title}>
              {s.items.map((e) => (
                <ListRow
                  key={e.id}
                  title={e.title}
                  meta={<EpisodeMeta episode={e} next={e.id === nextUp?.id} />}
                  actions={
                    <>
                      <IconButton icon={InfoIcon} label={t("jf.details")} onClick={() => route.navigate(["item", e.id])} />
                      <IconButton
                        icon={PlayIcon}
                        label={t("jf.playEpisode", { episode: e.title })}
                        disabled={!pick.player}
                        onClick={() => onPlay(e, true)}
                      />
                    </>
                  }
                />
              ))}
            </List>
          </TabsContent>
        ))}
      </Tabs>
    </Section>
  );
}

function EpisodeMeta({ episode, next }: { episode: MediaItem; next: boolean }) {
  const t = useT();
  const left = episode.resume && episode.duration ? t("jf.left", { time: clock(episode.duration - episode.resume) }) : null;
  const line = [episode.subtitle?.split(" · ")[0], episode.played ? t("jf.watched") : left].filter(Boolean).join(" · ");
  return (
    <Inline gap={2} wrap>
      {next && <Badge>{t("jf.nextUp")}</Badge>}
      {line && <span>{line}</span>}
    </Inline>
  );
}

function Contents({ section }: { section: MediaSection }) {
  const t = useT();
  const open = useOpen();
  const route = usePageRoute();
  if (section.items.length === 0) return <EmptyState icon={FilmStripIcon} title={t("jf.empty")} />;
  return (
    // Untitled: the section is the collection's contents, and the page already names it.
    <Section
      actions={
        section.node ? (
          <Button variant="ghost" size="sm" onClick={() => route.navigate(["browse", section.node!])}>
            {t("jf.seeAll")}
          </Button>
        ) : undefined
      }
    >
      <MediaGrid items={section.items} onSelect={open} overlay={marks} />
    </Section>
  );
}
