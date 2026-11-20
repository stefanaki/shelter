// The spotify plugin's UI: the library's card (the SDK's media browser) and the players'
// cards. Pages come with slice 17; until then the library is drawn in its entity's card.
import { MediaBrowser, MediaPlayerCard, Panel, SurfaceContext, type UiProps } from "@shelter/sdk";

export default function SpotifyUi(props: UiProps) {
  if (props.slot !== "card") return null;
  const { entity, surface } = props;
  if (entity.type === "media_player") {
    return (
      <SurfaceContext.Provider value={surface}>
        <MediaPlayerCard entity={entity} />
      </SurfaceContext.Provider>
    );
  }
  if (entity.type !== "media_source") return null;
  return (
    <SurfaceContext.Provider value={surface}>
      <Panel title={entity.name}>
        <MediaBrowser source={entity.id} surface={surface} />
      </Panel>
    </SurfaceContext.Provider>
  );
}
