// The spotify plugin's UI: the library's card (the SDK's media browser) and the players'
// cards, by size.
import { MediaBrowser, Panel, PlayerCard, SurfaceContext, type PluginUi } from "@shelter/sdk";
import { Disc3, Library } from "lucide-react";

export default {
  sizes: {
    media_player: { min: [3, 2], default: [4, 2], max: [6, 4] },
    media_source: { min: [4, 4], default: [6, 6], max: [12, 10] },
  },
  icon: (entity) => (entity.type === "media_source" ? Library : Disc3),
  card: ({ entity, size, surface }) => {
    if (entity.type === "media_player") return <PlayerCard entity={entity} size={size} />;
    if (entity.type !== "media_source") return null;
    return (
      <SurfaceContext.Provider value={surface}>
        <Panel title={entity.name}>
          <MediaBrowser source={entity.id} surface={surface} />
        </Panel>
      </SurfaceContext.Provider>
    );
  },
} satisfies PluginUi;
