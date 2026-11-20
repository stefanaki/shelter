// The pipewire plugin's UI: a card per audio output.
import type { PluginUi } from "@shelter/sdk";
import { Speaker } from "lucide-react";
import { AudioCard } from "./AudioCard";

export default {
  sizes: { audio_output: { min: [3, 2], default: [4, 3], max: [6, 5] } },
  icon: () => Speaker,
  card: ({ entity }) => <AudioCard entity={entity} />,
} satisfies PluginUi;
