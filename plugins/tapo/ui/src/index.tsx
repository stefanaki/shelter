// The tapo plugin's UI: a card per light.
import type { UiProps } from "@shelter/sdk";
import { LightCard } from "./LightCard";

export default function TapoUi(props: UiProps) {
  if (props.slot !== "card") return null;
  return props.entity.type === "tapo.light" ? <LightCard entity={props.entity} /> : null;
}
