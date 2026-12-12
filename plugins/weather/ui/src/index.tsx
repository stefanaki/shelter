import { stateOf, type PluginUi } from "@shelter/sdk";
import { CloudSunIcon } from "@phosphor-icons/react";
import { skyTone } from "./conditions";
import { ForecastCard } from "./ForecastCard";
import type { ForecastState } from "./types.gen";

export default {
  entities: {
    "weather.forecast": {
      // By default now, the hours ahead and today's facts: the dashboard's hero.
      sizes: { min: [2, 2], default: [4, 3], max: [4, 5] },
      icon: () => CloudSunIcon,
      card: ForecastCard,
      tone: (entity) => {
        const now = stateOf<ForecastState>(entity)?.current;
        return now ? skyTone(now.code, now.is_day) : null;
      },
    },
  },
} satisfies PluginUi;
