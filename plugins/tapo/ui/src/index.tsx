// The tapo plugin's UI: a card per light.
import type { PluginUi } from "@shelter/sdk";
import { Lightbulb } from "lucide-react";
import { LightCard } from "./LightCard";

export default {
  sizes: { "tapo.light": { min: [3, 3], default: [4, 4], max: [6, 6] } },
  icon: () => Lightbulb,
  card: ({ entity }) => (entity.type === "tapo.light" ? <LightCard entity={entity} /> : null),
} satisfies PluginUi;
