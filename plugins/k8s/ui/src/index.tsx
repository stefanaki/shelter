import { Page, type PluginUi } from "@shelter/sdk";
import { GaugeIcon, WarningIcon } from "@phosphor-icons/react";
import { AlertsCard, alertsTone } from "./AlertsCard";
import { ClusterPage } from "./ClusterPage";
import { SensorCard } from "./SensorCard";

export default {
  entities: {
    "k8s.sensor": {
      sizes: { min: [2, 2], default: [2, 2], max: [4, 3] },
      icon: () => GaugeIcon,
      card: SensorCard,
    },
    "k8s.alerts": {
      sizes: { min: [3, 2], default: [4, 3], max: [8, 6] },
      icon: () => WarningIcon,
      tone: alertsTone,
      card: AlertsCard,
    },
  },
  pages: [
    {
      id: "cluster",
      view: ({ connection }) => (
        <Page width="content">
          <ClusterPage connection={connection} />
        </Page>
      ),
    },
  ],
} satisfies PluginUi;
