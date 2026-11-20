// The jellyfin plugin's UI: the library's card, the SDK's media browser. Players are the
// screen's (and any other stream player's), so it draws no player cards.
// Pages come with slice 17; until then the library is drawn in its entity's card.
import { MediaBrowser, Panel, SurfaceContext, type UiProps } from "@shelter/sdk";

export default function JellyfinUi(props: UiProps) {
  if (props.slot !== "card" || props.entity.type !== "media_source") return null;
  return (
    <SurfaceContext.Provider value={props.surface}>
      <Panel title={props.entity.name}>
        <MediaBrowser source={props.entity.id} surface={props.surface} />
      </Panel>
    </SurfaceContext.Provider>
  );
}
