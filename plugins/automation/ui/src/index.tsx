import type { PluginUi } from "@shelter/sdk";
import { FlowArrowIcon, SparkleIcon } from "@phosphor-icons/react";
import { AutomationCard, SceneCard } from "./AutomationCard";
import { AutomationsPage } from "./AutomationsPage";
import { isScene } from "./automations";

export default {
  entities: {
    "automation.automation": {
      sizes: { min: [2, 2], default: [3, 2], max: [4, 3] },
      icon: (entity) => (isScene(entity) ? SparkleIcon : FlowArrowIcon),
      card: ({ entity }) =>
        isScene(entity) ? (
          <SceneCard entity={entity} />
        ) : (
          <AutomationCard entity={entity} />
        ),
    },
  },
  pages: [
    {
      id: "automations",
      view: ({ connection }) => <AutomationsPage connection={connection} />,
    },
  ],
} satisfies PluginUi;
