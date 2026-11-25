// The Cluster page: headline numbers, CPU and memory by namespace, alerts and unhealthy pods.
// The shell's header holds its title.
import {
  DataTable,
  Grid,
  operations,
  Section,
  Stack,
  TimeSeriesChart,
  useEntity,
} from "@shelter/sdk";
import { useAlertsTable } from "./AlertsCard";
import { useT, type MessageKey } from "./i18n";
import { SensorStat } from "./SensorCard";
import type { K8SOperations } from "./types.gen";

const k8s = operations<K8SOperations>();

const STATS: [string, MessageKey][] = [
  ["cpu", "k8s.cpu"],
  ["memory", "k8s.memory"],
  ["pods", "k8s.pods"],
  ["pods_unhealthy", "k8s.unhealthy"],
  ["nodes", "k8s.nodes"],
];
const RANGE = { range: "6h" } as const;
const CHART_REFRESH_S = 60;
const TABLE_REFRESH_S = 30;

/** The page of one connection: its entities are `<connection>.<local id>`, and its queries
 * run on it. */
export function ClusterPage({ connection }: { connection: string }) {
  const t = useT();
  const cpu = k8s.useQuery(connection, "k8s.cpu_by_namespace", RANGE, {
    refresh: CHART_REFRESH_S,
  });
  const memory = k8s.useQuery(connection, "k8s.memory_by_namespace", RANGE, {
    refresh: CHART_REFRESH_S,
  });
  const pods = k8s.useQuery(
    connection,
    "k8s.unhealthy_pods",
    {},
    { refresh: TABLE_REFRESH_S },
  );
  const alerts = useAlertsTable(useEntity(`${connection}.alerts`));
  return (
    <Stack gap={4}>
      <Grid columns={5} narrow={2} gap={4}>
        {STATS.map(([local, label]) => (
          <StatOf key={local} id={`${connection}.${local}`} label={t(label)} />
        ))}
      </Grid>
      <Section title={t("k8s.usage")}>
        <Grid columns={2} narrow={1} gap={4}>
          <TimeSeriesChart
            title={t("k8s.cpuByNamespace")}
            query={cpu}
            stacked
          />
          <TimeSeriesChart
            title={t("k8s.memoryByNamespace")}
            query={memory}
            stacked
          />
        </Grid>
      </Section>
      {/* Full width: the alerts' summaries need it. */}
      <Section title={t("k8s.health")}>
        <Stack gap={4}>
          {alerts && (
            <DataTable
              title={t("k8s.alerts")}
              query={{ data: alerts, error: null, loading: false }}
              empty={t("alerts.none")}
            />
          )}
          <DataTable
            title={t("k8s.unhealthyPods")}
            query={pods}
            empty={t("k8s.allHealthy")}
          />
        </Stack>
      </Section>
    </Stack>
  );
}

function StatOf({ id, label }: { id: string; label: string }) {
  const entity = useEntity(id);
  return entity ? <SensorStat entity={entity} label={label} card /> : null;
}
