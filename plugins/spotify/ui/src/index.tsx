// The spotify plugin's UI: the library's card and its detail (every shelf), the players'
// cards and their detail with the queue, and the Spotify page.
import { NowPlaying, PlayerCard, playerTone, useAction, type EntityOut, type PluginUi } from "@shelter/sdk";
import { BooksIcon, DiscIcon } from "@phosphor-icons/react";
import { Queue } from "./Queue";
import { SourceCard } from "./SourceCard";
import { SpotifyPage } from "./SpotifyPage";

function PlayerDetail({ entity }: { entity: EntityOut }) {
  const call = useAction();
  return (
    <NowPlaying entity={entity}>
      <Queue
        player={entity}
        onPlay={(item) => void call("media.play", { player: entity.id, item: item.id }).catch(() => undefined)}
      />
    </NowPlaying>
  );
}

export default {
  sizes: {
    media_player: { min: [3, 2], default: [4, 2], max: [8, 4] },
    media_source: { min: [3, 2], default: [4, 3], max: [8, 3] },
  },
  icon: (entity) => (entity.type === "media_source" ? BooksIcon : DiscIcon),
  tone: playerTone,
  card: ({ entity, size }) => {
    if (entity.type === "media_player") return <PlayerCard entity={entity} size={size} />;
    if (entity.type === "media_source") return <SourceCard entity={entity} size={size} />;
    return null;
  },
  detail: ({ entity }) => {
    if (entity.type === "media_player") return <PlayerDetail entity={entity} />;
    if (entity.type === "media_source") return <SourceCard entity={entity} />;
    return null;
  },
  detailSize: "fixed",
  page: ({ page }) => <SpotifyPage page={page} />,
} satisfies PluginUi;
