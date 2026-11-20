// The pipewire plugin's UI: a card per audio output.
import type { UiProps } from "@shelter/sdk";
import { AudioCard } from "./AudioCard";

export default function PipewireUi(props: UiProps) {
  return props.slot === "card" ? <AudioCard entity={props.entity} /> : null;
}
