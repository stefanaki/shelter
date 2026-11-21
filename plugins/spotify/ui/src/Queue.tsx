// What plays next on a player: `spotify.queue`, asked again when the track changes.
import {
  ErrorState,
  LoadingState,
  Section,
  Text,
  TrackList,
  playerValue,
  useHubQuery,
  type EntityOut,
  type MediaItem,
  type MediaPage,
} from "@shelter/sdk";
import { useEffect, useRef } from "react";
import { useT } from "./i18n";

export function Queue({ player, onPlay }: { player: EntityOut; onPlay(item: MediaItem): void }) {
  const t = useT();
  const queue = useHubQuery<MediaPage>("spotify.queue", { player: player.id });
  const now = playerValue(player)?.item?.id ?? null;
  const asked = useRef(now);
  const { reload } = queue;
  useEffect(() => {
    if (asked.current === now) return;
    asked.current = now;
    reload();
  }, [now, reload]);
  return (
    <Section title={t("queue.next")}>
      {queue.error !== null && !queue.data ? <ErrorState title={t("failed")} message={queue.error} onRetry={reload} /> : null}
      {queue.loading ? <LoadingState lines={2} /> : null}
      {queue.data && queue.data.items.length === 0 ? <Text role="muted">{t("queue.empty")}</Text> : null}
      {queue.data && queue.data.items.length > 0 ? <TrackList items={queue.data.items} onPlay={onPlay} /> : null}
    </Section>
  );
}
