// The lgtv plugin's UI: the TV's card by size, and its remote in the detail.
import type { PluginUi } from "@shelter/sdk";
import { TelevisionIcon } from "@phosphor-icons/react";
import { Remote } from "./Remote";
import { TvCard } from "./TvCard";

export default {
  sizes: { tv: { min: [2, 2], default: [4, 2], max: [4, 4] } },
  icon: () => TelevisionIcon,
  card: ({ entity, size }) => <TvCard entity={entity} size={size} />,
  detail: ({ entity }) => <Remote entity={entity} />,
} satisfies PluginUi;
