import type { PluginUi } from "@shelter/sdk";
import { CloudSunIcon } from "@phosphor-icons/react";
import { ForecastCard } from "./ForecastCard";

export default {
  entities: {
    "weather.forecast": {
      sizes: { min: [2, 2], default: [4, 2], max: [4, 5] },
      icon: () => CloudSunIcon,
      card: ForecastCard,
    },
  },
} satisfies PluginUi;
