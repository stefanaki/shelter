import type { PluginUi } from "@shelter/sdk";
import { LightbulbIcon, PlugIcon } from "@phosphor-icons/react";
import { LightCard, LightDetail, lightTone } from "./LightCard";
import { PlugCard } from "./PlugCard";
import { PlugDetail } from "./PlugDetail";
import { plugTone } from "./plug";

export default {
  entities: {
    "tapo.light": {
      sizes: { min: [2, 2], default: [4, 2], max: [4, 4] },
      icon: () => LightbulbIcon,
      tone: lightTone,
      card: LightCard,
      detail: LightDetail,
    },
    "tapo.plug": {
      // Two rows hold everything: a taller card would only add space.
      sizes: { min: [2, 2], default: [4, 2], max: [4, 2] },
      icon: () => PlugIcon,
      tone: plugTone,
      card: PlugCard,
      detail: PlugDetail,
    },
  },
} satisfies PluginUi;
