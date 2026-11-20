// The screen plugin's UI: a screen player's card. The player itself is the TV app
// (web/src/tv/Player.tsx).
import { MediaPlayerCard, SurfaceContext, type UiProps } from "@shelter/sdk";

export default function ScreenUi(props: UiProps) {
  if (props.slot !== "card" || props.entity.type !== "media_player") return null;
  return (
    <SurfaceContext.Provider value={props.surface}>
      <MediaPlayerCard entity={props.entity} />
    </SurfaceContext.Provider>
  );
}
