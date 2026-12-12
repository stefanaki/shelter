import { NowPlaying, PlayerCard, playerTone } from "@shelter/media";
import { Page, type Entity, type PluginUi } from "@shelter/sdk";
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
  pages: [
    {
      id: MUSIC,
      view: ({ connection }) => (
        <Page width="full">
          <SpotifyPage connection={connection} />
        </Page>
      ),
    },
  ],
} satisfies PluginUi;
