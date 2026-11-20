// The k8s plugin's UI: stat tiles, the alerts card, and the Cluster page.
import type { PluginUi } from "@shelter/sdk";
import { Gauge, TriangleAlert } from "lucide-react";
import { AlertsCard } from "./AlertsCard";
import { ClusterPage } from "./ClusterPage";
import { Stat } from "./Stat";

export default {
  sizes: {
    "k8s.sensor": { min: [2, 2], default: [2, 2], max: [4, 3] },
    "k8s.alerts": { min: [3, 2], default: [4, 3], max: [8, 6] },
  },
  icon: (entity) => (entity.type === "k8s.alerts" ? TriangleAlert : Gauge),
  card: ({ entity }) => {
    if (entity.type === "k8s.alerts") return <AlertsCard entity={entity} />;
    if (entity.type === "k8s.sensor") return <Stat entity={entity} />;
    return null;
  },
  page: ({ page }) => (page.endsWith(".cluster") ? <ClusterPage page={page} /> : null),
} satisfies PluginUi;
