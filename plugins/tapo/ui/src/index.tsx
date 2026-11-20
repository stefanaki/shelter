// The tapo plugin's UI: a card per light.
import type { UiProps } from "@shelter/sdk";
import { LightCard } from "./LightCard";

export default function TapoUi(props: UiProps) {
  return props.slot === "card" ? <LightCard entity={props.entity} /> : null;
}
