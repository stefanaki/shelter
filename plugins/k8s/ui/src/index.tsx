// The k8s plugin's UI: stat tiles, the alerts card, and the Cluster page.
import type { UiProps } from "@shelter/sdk";
import { AlertsCard } from "./AlertsCard";
import { ClusterPage } from "./ClusterPage";
import { Stat } from "./Stat";

export default function K8sUi(props: UiProps) {
  if (props.slot === "page") return props.page.endsWith(".cluster") ? <ClusterPage page={props.page} /> : null;
  if (props.slot !== "card") return null;
  if (props.entity.type === "k8s.alerts") return <AlertsCard entity={props.entity} />;
  if (props.entity.type === "k8s.sensor") return <Stat entity={props.entity} />;
  return null;
}
