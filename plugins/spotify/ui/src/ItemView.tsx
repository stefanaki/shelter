// One album, playlist, artist or track under the way to it (Home › Artist › Album; Library ›
// Playlist) and a Back to its parent: its art and facts, play and shuffle-play, save, and its
// sections (an album's tracks, an artist's popular tracks and albums).
import {
  MediaArt,
  MediaDetailSkeleton,
  useMediaDetail,
  type MediaItem,
} from "@shelter/media";
import {
  ErrorState,
  IconButton,
  Inline,
  PageHeader,
  Stack,
  Text,
  type Crumb,
} from "@shelter/sdk";
import { PlayIcon, ShuffleIcon } from "@phosphor-icons/react";
import { useT, type Translate } from "./i18n";
import { pathOf } from "./play";
import { ItemSection, SaveButton, type ItemHandlers } from "./Sections";

export function ItemView({
  library,
  id,
  ...on
}: { library: string; id: string } & ItemHandlers) {
  const t = useT();
  const detail = useMediaDetail(library, id);
  if (detail.error !== null && !detail.data) {
    return (
      <Stack gap={4}>
        <PageHeader title={t("details")} back={[]} />
        <ErrorState
          title={t("failed")}
          message={detail.error}
          onRetry={detail.reload}
        />
      </Stack>
    );
  }
  if (!detail.data) return <MediaDetailSkeleton shape="square" />;
  const {
    item,
    year,
    genres = [],
    overview,
    sections = [],
    parents = [],
  } = detail.data;
  const facts = [item.subtitle, year, ...genres.slice(0, 3)]
    .filter(Boolean)
    .join(" · ");
  const way = wayTo(item, parents, t);
  return (
    <Stack gap={6}>
      <PageHeader
        title={item.title}
        crumbs={way}
        back={way[way.length - 2]!.path}
      />
      <div className="flex min-w-0 flex-col gap-4 md:flex-row md:items-end md:gap-6">
        <MediaArt item={item} size="lg" />
        <Stack gap={3} className="min-w-0 flex-1">
          {facts ? <Text role="muted">{facts}</Text> : null}
          <Actions item={item} {...on} />
          {overview ? <Text role="muted">{overview}</Text> : null}
        </Stack>
      </div>
      {sections.map((section) => (
        <ItemSection key={section.id} section={section} {...on} />
      ))}
    </Stack>
  );
}

/** Home, or Library for a playlist; then the item's parents (an album's artist); then it. */
function wayTo(
  item: MediaItem,
  parents: readonly MediaItem[],
  t: Translate,
): Crumb[] {
  const top =
    item.kind === "playlist"
      ? { label: t("nav.library"), path: ["library", "playlists"] }
      : { label: t("nav.home"), path: [] };
  return [
    top,
    ...parents.map((p) => ({ label: p.title, path: pathOf(p) })),
    { label: item.title, path: ["item", item.id] },
  ];
}

function Actions({
  item,
  playback,
  saved: savedOf,
  onSave,
}: { item: MediaItem } & ItemHandlers) {
  const t = useT();
  const saved = savedOf(item);
  if (!item.playable) return null;
  return (
    <Inline gap={2}>
      <IconButton
        icon={PlayIcon}
        label={t("item.play")}
        variant="default"
        size="lg"
        onClick={() => playback.play(item)}
      />
      {item.kind !== "track" ? (
        <IconButton
          icon={ShuffleIcon}
          label={t("item.shuffle")}
          variant="secondary"
          size="lg"
          onClick={() => playback.shufflePlay(item)}
        />
      ) : null}
      {saved !== null ? (
        <SaveButton saved={saved} onClick={() => onSave(item)} />
      ) : null}
    </Inline>
  );
}
