// Items as the page draws them: tracks as a track list with their row actions, anything else
// as a shelf of tiles.
import {
  Button,
  IconButton,
  Inline,
  MediaRow,
  Section,
  Stack,
  TrackList,
  type MediaItem,
  type MediaSection,
} from "@shelter/sdk";
import { CaretRightIcon, HeartIcon, ListPlusIcon } from "@phosphor-icons/react";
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
  /** Saved as the person last set it, before the source says so. */
  saved(item: MediaItem): boolean | null;
  onSave(item: MediaItem): void;
}

export const isTracks = (items: readonly MediaItem[]) => items.length > 0 && items.every((i) => i.kind === "track");

export function ItemSection({ section, ...on }: { section: MediaSection } & ItemHandlers) {
  const t = useT();
  const title = sectionTitle(section, "detail", t);
  const node = section.node;
  if (!isTracks(section.items)) {
    return <MediaRow title={title} items={section.items} onSelect={on.onOpen} onMore={node ? () => on.onMore(node) : undefined} />;
  }
  return (
    <Section title={title} actions={node ? <IconButton icon={CaretRightIcon} size="sm" label={t("more")} onClick={() => on.onMore(node)} /> : undefined}>
      <Tracks items={section.items} {...on} />
    </Section>
  );
}

/** A track list; `more` adds a button under it for the next page. */
export function Tracks({
  items,
  more,
  playback,
  playing,
  saved,
  onSave,
}: { items: readonly MediaItem[]; more?: () => void } & ItemHandlers) {
  const t = useT();
  const list = (
    <TrackList
      items={items}
      current={currentIn(items, playing)}
      onPlay={playback.play}
      actions={(item) => <TrackActions item={item} playback={playback} saved={saved(item)} onSave={onSave} />}
    />
  );
  if (!more) return list;
  return (
    <Stack gap={4}>
      {list}
      <Inline>
        <Button variant="outline" size="sm" onClick={more}>
          {t("more")}
        </Button>
      </Inline>
    </Stack>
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
      <IconButton icon={ListPlusIcon} size="sm" label={t("item.queue")} onClick={() => playback.queue(item)} />
      {saved !== null ? <SaveButton saved={saved} size="sm" onClick={() => onSave(item)} /> : null}
    </>
  );
}

export function SaveButton({ saved, size, onClick }: { saved: boolean; size?: "sm" | "default"; onClick(): void }) {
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
