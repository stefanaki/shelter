// The weather plugin's UI: the forecast's card, by size.
import type { PluginUi } from "@shelter/sdk";
import { CloudSunIcon } from "@phosphor-icons/react";
import { ForecastCard } from "./Forecast";

const FORECAST = "weather.forecast";

export default {
  sizes: { [FORECAST]: { min: [2, 2], default: [4, 2], max: [4, 5] } },
  icon: () => CloudSunIcon,
  card: ({ entity, size }) => (entity.type === FORECAST ? <ForecastCard entity={entity} size={size} /> : null),
} satisfies PluginUi;
