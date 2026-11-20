// The Cluster page: headline numbers, CPU and memory by namespace, alerts and unhealthy pods.
import { PageTitle, Row, useEntity, usePage, type PageOut } from "@shelter/sdk";
import { AlertsCard } from "./AlertsCard";
import { DataTable } from "./DataTable";
import { useT, type MessageKey } from "./i18n";
import { Stat } from "./Stat";
import { TimeSeries } from "./TimeSeries";

const STATS: [string, MessageKey][] = [
  ["cpu", "k8s.cpu"],
  ["memory", "k8s.memory"],
  ["pods", "k8s.pods"],
  ["pods_unhealthy", "k8s.unhealthy"],
  ["nodes", "k8s.nodes"],
];
const RANGE = { range: "6h" };

/** `page` is `<connection>.cluster`: that connection's entities and queries. */
export function ClusterPage({ page }: { page: string }) {
  const t = useT();
  const out = usePage(page);
  const connection = out?.connection;
  const entity = (local: string) => entityOf(out, page, local);
  const query = (name: string) => queryOf(out, name);
  return (
    <>
      <PageTitle>{t("k8s.cluster")}</PageTitle>
      <Row>
        {STATS.map(([local, label]) => (
          <StatOf key={local} id={entity(local)} label={t(label)} />
        ))}
      </Row>
      <Row>
        <TimeSeries
          title={t("k8s.cpuByNamespace")}
          connection={connection}
          query={query("cpu_by_namespace")}
          args={RANGE}
          stacked
        />
        <TimeSeries
          title={t("k8s.memoryByNamespace")}
          connection={connection}
          query={query("memory_by_namespace")}
          args={RANGE}
          stacked
        />
      </Row>
      <Row>
        <AlertsOf id={entity("alerts")} />
        <DataTable
          title={t("k8s.unhealthyPods")}
          connection={connection}
          query={query("unhealthy_pods")}
          empty={t("k8s.allHealthy")}
        />
      </Row>
    </>
  );
}

/** The page's entity `local`; before the page arrives, by the `<connection>.<local>` rule. */
function entityOf(out: PageOut | undefined, page: string, local: string): string {
  return out?.entities.find((e) => e.endsWith(`.${local}`)) ?? `${page.split(".")[0]}.${local}`;
}

/** The operation id of the page's query `name` (`<plugin>.<name>`). */
function queryOf(page: PageOut | undefined, name: string): string | undefined {
  return page?.queries.find((q) => q.endsWith(`.${name}`));
}

function StatOf({ id, label }: { id: string; label: string }) {
  const entity = useEntity(id);
  return entity ? <Stat entity={entity} label={label} /> : null;
}

function AlertsOf({ id }: { id: string }) {
  const entity = useEntity(id);
  return entity ? <AlertsCard entity={entity} /> : null;
}
