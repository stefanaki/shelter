// The spotify plugin's UI: the library's card and its detail (every shelf), the players'
// cards and their detail with the queue, and the Spotify page.
import { NowPlaying, PlayerCard, playerTone } from "@shelter/media";
import type { Entity, PluginUi } from "@shelter/sdk";
import { BooksIcon, DiscIcon } from "@phosphor-icons/react";
import { LibraryCard } from "./LibraryCard";
import { MUSIC } from "./pages";
import { spotify } from "./play";
import { Queue } from "./Queue";
import { SpotifyPage } from "./SpotifyPage";

function PlayerDetail({ entity }: { entity: Entity }) {
  return (
    <NowPlaying entity={entity}>
      <Queue
        player={entity}
        onPlay={(item) =>
          void spotify
            .call(entity.id, "media.player.play", { item: item.id })
            .catch(() => undefined)
        }
      />
    </NowPlaying>
  );
}

export default {
  entities: {
    "spotify.player": {
      sizes: { min: [3, 2], default: [4, 2], max: [8, 4] },
      icon: () => DiscIcon,
      tone: playerTone,
      card: ({ entity, size }) => <PlayerCard entity={entity} size={size} />,
      detail: PlayerDetail,
      detailSize: "fixed",
    },
    "spotify.library": {
      sizes: { min: [3, 2], default: [4, 3], max: [8, 3] },
      icon: () => BooksIcon,
      card: LibraryCard,
      detail: ({ entity }) => <LibraryCard entity={entity} />,
      detailSize: "fixed",
    },
  },
  pages: [{ id: MUSIC, view: SpotifyPage }],
} satisfies PluginUi;
