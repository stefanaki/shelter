// The lgtv plugin's UI: the TV's card.
import { SurfaceContext, type PluginUi } from "@shelter/sdk";
import { Tv } from "lucide-react";
import { TvCard } from "./TvCard";

export default {
  sizes: { tv: { min: [3, 3], default: [4, 5], max: [6, 8] } },
  icon: () => Tv,
  card: ({ entity, surface }) => (
    <SurfaceContext.Provider value={surface}>
      <TvCard entity={entity} />
    </SurfaceContext.Provider>
  ),
} satisfies PluginUi;
