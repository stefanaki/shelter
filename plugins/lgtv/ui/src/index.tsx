import type { PluginUi } from "@shelter/sdk";
import { TelevisionIcon } from "@phosphor-icons/react";
import { TvCard } from "./TvCard";
import { TvDetail } from "./TvDetail";
import { tvTone } from "./tv";

export default {
  entities: {
    "lgtv.tv": {
      sizes: { min: [2, 2], default: [4, 2], max: [4, 4] },
      icon: () => TelevisionIcon,
      tone: tvTone,
      card: TvCard,
      detail: TvDetail,
    },
  },
} satisfies PluginUi;
