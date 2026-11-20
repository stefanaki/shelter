// The lgtv plugin's UI: the TV's card.
import { SurfaceContext, type UiProps } from "@shelter/sdk";
import { TvCard } from "./TvCard";

export default function LgtvUi(props: UiProps) {
  if (props.slot !== "card") return null;
  return (
    <SurfaceContext.Provider value={props.surface}>
      <TvCard entity={props.entity} />
    </SurfaceContext.Provider>
  );
}
