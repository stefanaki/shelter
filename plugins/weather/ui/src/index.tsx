// The weather plugin's UI: the forecast's card, and the forecast on the TV's idle screen.
import type { PluginUi } from "@shelter/sdk";
import { CloudSun } from "lucide-react";
import { IdleForecast } from "./IdleForecast";
import { WeatherCard } from "./WeatherCard";

export default {
  sizes: { "weather.forecast": { min: [3, 2], default: [4, 3], max: [8, 5] } },
  icon: () => CloudSun,
  card: ({ entity }) => <WeatherCard entity={entity} />,
  idle: ({ entity }) => <IdleForecast entity={entity} />,
} satisfies PluginUi;
