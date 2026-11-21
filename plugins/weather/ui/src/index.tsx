// The weather plugin's UI: the forecast's card, by size, and the forecast on the TV's idle
// screen.
import type { PluginUi } from "@shelter/sdk";
import { CloudSun } from "@phosphor-icons/react";
import { ForecastCard } from "./Forecast";
import { IdleForecast } from "./IdleForecast";

const FORECAST = "weather.forecast";

export default {
  sizes: { [FORECAST]: { min: [2, 2], default: [4, 2], max: [4, 5] } },
  icon: () => CloudSun,
  card: ({ entity, size }) => (entity.type === FORECAST ? <ForecastCard entity={entity} size={size} /> : null),
  idle: ({ entity }) => (entity.type === FORECAST ? <IdleForecast entity={entity} /> : null),
} satisfies PluginUi;
