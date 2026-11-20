// The weather plugin's UI: the forecast's card, and the forecast on the TV's idle screen.
import type { UiProps } from "@shelter/sdk";
import { IdleForecast } from "./IdleForecast";
import { WeatherCard } from "./WeatherCard";

export default function WeatherUi(props: UiProps) {
  if (props.slot === "card") return <WeatherCard entity={props.entity} />;
  if (props.slot === "idle") return <IdleForecast entity={props.entity} />;
  return null;
}
