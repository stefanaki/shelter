// A series' episodes, a season to a tab, the next one marked. A row opens its episode; its
// button plays it. The season shown lives in the route, so Back returns to it.
import { clock, MediaArt } from "@shelter/media";
import {
  Badge,
  cn,
  FOCUS_RING,
  IconButton,
  Inline,
  Section,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@shelter/sdk";
import { PlayIcon } from "@phosphor-icons/react";
import { useT } from "./i18n";
import { useOpen } from "./nav";
import type { MediaItem, MediaSection } from "./types.gen";
import { marks } from "./WatchedMarks";

/** "S1 E2", from an episode's subtitle; null for anything else. */
export const episodeCode = (item: MediaItem) =>
  item.kind === "episode" ? (item.subtitle?.split(" · ")[0] ?? null) : null;

export function Seasons({
  seasons,
  shown,
  nextUp,
  player,
  onShow,
  onPlay,
}: {
  seasons: MediaSection[];
  shown: string | null;
  nextUp: MediaItem | undefined;
  player: string | null;
  onShow(season: string): void;
  onPlay(episode: MediaItem): void;
}) {
  const t = useT();
  const first =
    seasons.find((s) => s.items.some((e) => e.id === nextUp?.id)) ??
    seasons[0]!;
  const season = seasons.find((s) => s.id === shown) ?? first;
  const list = (s: MediaSection) => (
    <Episodes section={s} nextUp={nextUp} player={player} onPlay={onPlay} />
  );
  if (seasons.length === 1)
    return <Section title={season.title}>{list(season)}</Section>;
  return (
    <Section title={t("jf.seasons")}>
      <Tabs value={season.id} onValueChange={onShow}>
        <TabsList>
          {seasons.map((s) => (
            <TabsTrigger key={s.id} value={s.id}>
              {s.title}
            </TabsTrigger>
          ))}
        </TabsList>
        {seasons.map((s) => (
          <TabsContent key={s.id} value={s.id}>
            {list(s)}
          </TabsContent>
        ))}
      </Tabs>
    </Section>
  );
}

function Episodes({
  section,
  nextUp,
  player,
  onPlay,
}: {
  section: MediaSection;
  nextUp: MediaItem | undefined;
  player: string | null;
  onPlay(episode: MediaItem): void;
}) {
  const t = useT();
  const open = useOpen();
  return (
    <ul aria-label={section.title} className="flex min-w-0 flex-col gap-3 pt-2">
      {section.items.map((e) => (
        <li key={e.id} className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => open(e)}
            className={cn(
              "flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left",
              FOCUS_RING,
            )}
          >
            <MediaArt item={e} shape="wide" size="sm" overlay={marks(e)} />
            <span className="flex min-w-0 flex-col gap-1">
              <span className="truncate font-medium">{e.title}</span>
              <EpisodeMeta episode={e} next={e.id === nextUp?.id} />
            </span>
          </button>
          <IconButton
            icon={PlayIcon}
            label={t("jf.playEpisode", { episode: e.title })}
            disabled={!player}
            onClick={() => onPlay(e)}
          />
        </li>
      ))}
    </ul>
  );
}

function EpisodeMeta({ episode, next }: { episode: MediaItem; next: boolean }) {
  const t = useT();
  const left =
    episode.resume && episode.duration
      ? t("jf.left", { time: clock(episode.duration - episode.resume) })
      : null;
  const line = [episodeCode(episode), episode.played ? t("jf.watched") : left]
    .filter(Boolean)
    .join(" · ");
  return (
    <Inline gap={2} wrap className="text-sm text-muted-foreground">
      {next && <Badge>{t("jf.nextUp")}</Badge>}
      {line && <span>{line}</span>}
    </Inline>
  );
}
