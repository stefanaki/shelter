// Items as the page draws them: tracks as a track list with their row actions, anything else
// as a shelf of tiles.
import {
  MediaGrid,
  MediaRow,
  TrackList,
  type MediaItem,
  type MediaList,
  type MediaSection,
  type Paging,
} from "@shelter/media";
import {
  Button,
  EmptyState,
  ErrorState,
  IconButton,
  Section,
  Stack,
} from "@shelter/sdk";
import { HeartIcon, ListPlusIcon } from "@phosphor-icons/react";
import { sectionTitle, useT } from "./i18n";
import { currentIn, type Playback } from "./play";

export interface ItemHandlers {
  playback: Playback;
  /** A tile pressed: open it or play it. */
  onOpen(item: MediaItem): void;
  /** Browse a node for more. */
  onMore(node: string): void;
  /** What the chosen player plays. */
  playing: MediaItem | null;
  /** Saved as the person last set it, before the library says so. */
  saved(item: MediaItem): boolean | null;
  onSave(item: MediaItem): void;
}

export const isTracks = (items: readonly MediaItem[]) =>
  items.length > 0 && items.every((i) => i.kind === "track");

export function ItemSection({
  section,
  ...on
}: { section: MediaSection } & ItemHandlers) {
  const t = useT();
  const title = sectionTitle(section, "detail", t);
  const node = section.node;
  if (!isTracks(section.items)) {
    return (
      <MediaRow
        title={title}
        items={section.items}
        onSelect={on.onOpen}
        onMore={node ? () => on.onMore(node) : undefined}
      />
    );
  }
  return (
    <Section
      title={title}
      actions={node ? <SeeAll onClick={() => on.onMore(node)} /> : undefined}
    >
      <Tracks items={section.items} {...on} />
    </Section>
  );
}

/** A text button that opens all of a section. */
export function SeeAll({ onClick }: { onClick(): void }) {
  const t = useT();
  return (
    <Button
      variant="ghost"
      size="sm"
      className="text-muted-foreground hover:text-foreground"
      onClick={onClick}
    >
      {t("seeAll")}
    </Button>
  );
}

/** A track list, a page at a time when it is given `more`, with its count from `total`. */
export function Tracks({
  items,
  more,
  loading,
  total,
  playback,
  playing,
  saved,
  onSave,
}: { items: readonly MediaItem[] } & Paging & ItemHandlers) {
  return (
    <TrackList
      items={items}
      current={currentIn(items, playing)}
      onPlay={playback.play}
      actions={(item) => (
        <TrackActions
          item={item}
          playback={playback}
          saved={saved(item)}
          onSave={onSave}
        />
      )}
      more={more}
      loading={loading}
      total={total}
    />
  );
}

function TrackActions({
  item,
  playback,
  saved,
  onSave,
}: {
  item: MediaItem;
  playback: Playback;
  saved: boolean | null;
  onSave(item: MediaItem): void;
}) {
  const t = useT();
  return (
    <>
      <IconButton
        icon={ListPlusIcon}
        size="sm"
        label={t("item.queue")}
        onClick={() => playback.queue(item)}
      />
      {saved !== null ? (
        <SaveButton saved={saved} size="sm" onClick={() => onSave(item)} />
      ) : null}
    </>
  );
}

export function SaveButton({
  saved,
  size,
  onClick,
}: {
  saved: boolean;
  size?: "sm" | "default";
  onClick(): void;
}) {
  const t = useT();
  return (
    <IconButton
      icon={HeartIcon}
      size={size}
      label={saved ? t("item.unsave") : t("item.save")}
      pressed={saved}
      onClick={onClick}
    />
  );
}

/** A folder's items: tracks as a track list, anything else as a grid; both page. */
export function Listed({
  list,
  tracks,
  ...on
}: { list: MediaList; tracks: boolean } & ItemHandlers) {
  const t = useT();
  if (list.error !== null && list.items.length === 0)
    return (
      <ErrorState
        title={t("failed")}
        message={list.error}
        onRetry={list.reload}
      />
    );
  if (!list.loading && list.items.length === 0)
    return <EmptyState title={t("empty")} />;
  const paging = { more: list.more, loading: list.loading, total: list.total };
  return (
    <Stack gap={4}>
      {tracks ? (
        <Tracks items={list.items} {...paging} {...on} />
      ) : (
        <MediaGrid
          items={list.items}
          shape="square"
          onSelect={on.onOpen}
          {...paging}
        />
      )}
      {list.error !== null ? (
        <ErrorState
          title={t("failed")}
          message={list.error}
          onRetry={list.reload}
        />
      ) : null}
    </Stack>
  );
}
