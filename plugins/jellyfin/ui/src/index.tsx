// The jellyfin plugin's UI: the library's card, the SDK's media browser. Players are the
// screen's (and any other stream player's), so it draws no player cards.
import { MediaBrowser, Panel, SurfaceContext, type PluginUi } from "@shelter/sdk";
import { Film } from "lucide-react";

export default {
  sizes: { media_source: { min: [4, 4], default: [6, 6], max: [12, 10] } },
  icon: () => Film,
  card: ({ entity, surface }) =>
    entity.type === "media_source" ? (
      <SurfaceContext.Provider value={surface}>
        <Panel title={entity.name}>
          <MediaBrowser source={entity.id} surface={surface} />
        </Panel>
      </SurfaceContext.Provider>
    ) : null,
} satisfies PluginUi;
