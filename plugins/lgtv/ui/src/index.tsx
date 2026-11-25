import type { PluginUi } from "@shelter/sdk";
import { TelevisionIcon } from "@phosphor-icons/react";
import { TvCard } from "./TvCard";
import { TvDetail } from "./TvDetail";

export default {
  entities: {
    "lgtv.tv": {
      sizes: { min: [2, 2], default: [4, 2], max: [4, 4] },
      icon: () => TelevisionIcon,
      card: TvCard,
      detail: TvDetail,
    },
  },
} satisfies PluginUi;
