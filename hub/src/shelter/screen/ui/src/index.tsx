// The screen plugin's UI: a screen player's card. The player itself is the TV app
// (web/src/tv/Player.tsx).
import { MediaPlayerCard, SurfaceContext, type PluginUi } from "@shelter/sdk";
import { MonitorPlay } from "lucide-react";

export default {
  sizes: { media_player: { min: [3, 2], default: [4, 2], max: [6, 4] } },
  icon: () => MonitorPlay,
  card: ({ entity, surface }) =>
    entity.type === "media_player" ? (
      <SurfaceContext.Provider value={surface}>
        <MediaPlayerCard entity={entity} />
      </SurfaceContext.Provider>
    ) : null,
} satisfies PluginUi;
