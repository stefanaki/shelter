import type { PluginUi } from "@shelter/sdk";
import { LightbulbIcon } from "@phosphor-icons/react";
import { LightCard, LightDetail, lightTone } from "./LightCard";

export default {
  entities: {
    "tapo.light": {
      sizes: { min: [2, 2], default: [4, 2], max: [4, 4] },
      icon: () => LightbulbIcon,
      tone: lightTone,
      card: LightCard,
      detail: LightDetail,
    },
  },
} satisfies PluginUi;
