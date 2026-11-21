// The tapo plugin's UI: a card per light, by size, and its full controls in the detail.
import type { PluginUi } from "@shelter/sdk";
import { Lightbulb } from "@phosphor-icons/react";
import { LightCard, LightDetail } from "./Light";

const LIGHT = "tapo.light";

export default {
  sizes: { [LIGHT]: { min: [2, 2], default: [4, 2], max: [4, 4] } },
  icon: () => Lightbulb,
  card: ({ entity, size }) => (entity.type === LIGHT ? <LightCard entity={entity} size={size} /> : null),
  detail: ({ entity }) => (entity.type === LIGHT ? <LightDetail entity={entity} /> : null),
} satisfies PluginUi;
