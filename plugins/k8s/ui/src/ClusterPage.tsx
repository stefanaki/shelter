// The Cluster page: headline numbers, CPU and memory by namespace, alerts and unhealthy pods.
// The shell's header holds its title.
import {
  DataTable,
  Grid,
  Section,
  Stack,
  TimeSeriesChart,
  useDataSource,
  useEntity,
  usePage,
  type PageOut,
} from "@shelter/sdk";
import { useAlertsTable } from "./Alerts";
import { useT, type MessageKey } from "./i18n";
import { SensorStat } from "./Sensor";

const STATS: [string, MessageKey][] = [
  ["cpu", "k8s.cpu"],
  ["memory", "k8s.memory"],
  ["pods", "k8s.pods"],
  ["pods_unhealthy", "k8s.unhealthy"],
  ["nodes", "k8s.nodes"],
];
const RANGE = { range: "6h" };
const CHART_REFRESH_S = 60;
const TABLE_REFRESH_S = 30;

/** `page` is `<connection>.cluster`: that connection's entities and queries. */
export function ClusterPage({ page }: { page: string }) {
  const t = useT();
  const out = usePage(page);
  const connection = out?.connection;
  const query = (name: string) => queryOf(out, name);
  const cpu = useDataSource({ connection, query: query("cpu_by_namespace"), args: RANGE, refresh: CHART_REFRESH_S, kind: "series" });
  const memory = useDataSource({ connection, query: query("memory_by_namespace"), args: RANGE, refresh: CHART_REFRESH_S, kind: "series" });
  const pods = useDataSource({ connection, query: query("unhealthy_pods"), refresh: TABLE_REFRESH_S, kind: "table" });
  const alerts = useAlertsTable(useEntity(entityOf(out, page, "alerts")));
  return (
    <Stack gap={4}>
      <Grid columns={5} narrow={2} gap={4}>
        {STATS.map(([local, label]) => (
          <StatOf key={local} id={entityOf(out, page, local)} label={t(label)} />
        ))}
      </Grid>
      <Section title={t("k8s.usage")}>
        <Grid columns={2} narrow={1} gap={4}>
          <TimeSeriesChart title={t("k8s.cpuByNamespace")} source={cpu} stacked />
          <TimeSeriesChart title={t("k8s.memoryByNamespace")} source={memory} stacked />
        </Grid>
      </Section>
      {/* Full width: the alerts' summaries need it. */}
      <Section title={t("k8s.health")}>
        <Stack gap={4}>
          {alerts && (
            <DataTable title={t("k8s.alerts")} source={{ data: alerts, error: null, loading: false }} empty={t("alerts.none")} />
          )}
          <DataTable title={t("k8s.unhealthyPods")} source={pods} empty={t("k8s.allHealthy")} />
        </Stack>
      </Section>
    </Stack>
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
  return entity ? <SensorStat entity={entity} label={label} card /> : null;
}
