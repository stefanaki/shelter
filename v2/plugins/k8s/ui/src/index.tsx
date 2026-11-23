// The k8s plugin's UI: a number per sensor card, the alerts card, and the Cluster page.
import type { PluginUi } from "@shelter/sdk";
import { GaugeIcon, WarningIcon } from "@phosphor-icons/react";
import { AlertsCard } from "./Alerts";
import { ClusterPage } from "./ClusterPage";
import { SensorStat } from "./Sensor";

export default {
  sizes: {
    "k8s.sensor": { min: [2, 2], default: [2, 2], max: [4, 3] },
    "k8s.alerts": { min: [3, 2], default: [4, 3], max: [8, 6] },
  },
  icon: (entity) => (entity.type === "k8s.alerts" ? WarningIcon : GaugeIcon),
  card: ({ entity, size }) => {
    if (entity.type === "k8s.alerts") return <AlertsCard entity={entity} size={size} />;
    if (entity.type === "k8s.sensor") return <SensorStat entity={entity} />;
    return null;
  },
  page: ({ page }) => (page.endsWith(".cluster") ? <ClusterPage page={page} /> : null),
} satisfies PluginUi;
