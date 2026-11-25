"""A cluster's headline numbers, charts, unhealthy pods and alerts, read-only.

Everything goes through the Kubernetes API with a read-only ServiceAccount token: the API
itself for pods and nodes, its service proxy for Prometheus and Alertmanager.
"""

import asyncio
import ssl
import time
from typing import Annotated, Literal

import httpx
from pydantic import BaseModel, Field, ValidationError
from shelter_core import (
    Connection,
    ConnectionHost,
    SeriesData,
    TableData,
    Value,
    action,
    query,
)

from shelter_k8s.charts import top_series, unhealthy_table
from shelter_k8s.cluster import Alert, Cluster
from shelter_k8s.entities import Alerts, AlertsState, Sensor, SensorState
from shelter_k8s.settings import K8sSettings

CPU = '100 * (1 - avg(rate(node_cpu_seconds_total{mode="idle"}[5m])))'
MEMORY = "100 * (1 - sum(node_memory_MemAvailable_bytes) / sum(node_memory_MemTotal_bytes))"
CPU_BY_NS = (
    'sum by (namespace) (rate(container_cpu_usage_seconds_total{container!="", image!=""}[5m]))'
)
MEM_BY_NS = 'sum by (namespace) (container_memory_working_set_bytes{container!="", image!=""})'

type ChartRange = Literal["1h", "6h", "24h", "7d"]
RANGE_SECONDS: dict[str, int] = {"1h": 3600, "6h": 6 * 3600, "24h": 86400, "7d": 7 * 86400}
POINTS = 240  # per series, whatever the range
MIN_STEP = 15  # seconds; Prometheus' usual scrape interval
TOP_NAMESPACES = 5  # one chart colour each; the rest are summed into "other"
MAX_SAMPLES = 50  # in a query_prometheus answer

SENSORS = {
    "cpu": "CPU",
    "memory": "Memory",
    "pods": "Pods running",
    "pods_unhealthy": "Unhealthy pods",
    "nodes": "Nodes ready",
}
ALERTS = "alerts"
SEEN = "alerts_seen"  # store key
SEVERITY_ORDER = {"critical": 0, "error": 1, "warning": 2, "info": 3}


class Sample(Value):
    labels: dict[str, str]
    value: float


class Samples(Value):
    samples: list[Sample]


class Seen(BaseModel):
    """What the alerts poll saw last, kept across starts so a restart fires nothing new."""

    firing: frozenset[str] = frozenset()  # fingerprints
    latest: Alert | None = None


class K8s(Connection[K8sSettings]):
    def __init__(self, host: ConnectionHost[K8sSettings]) -> None:
        super().__init__(host)
        ca_cert = self.settings.ca_cert
        # A cluster CA the system does not trust needs a client of its own.
        self._own_http = (
            httpx.AsyncClient(verify=ssl.create_default_context(cadata=ca_cert))
            if ca_cert
            else None
        )
        self._cluster = Cluster(
            self._own_http or self.http,
            self.settings.server,
            self.settings.token.get_secret_value(),
            prometheus=self.settings.prometheus,
            alertmanager=self.settings.alertmanager,
        )
        self._sensors = {local_id: Sensor(local_id, name) for local_id, name in SENSORS.items()}
        self._alerts = Alerts(ALERTS, "Cluster alerts")
        self._seen = Seen()
        # `refresh` and the timer may poll alerts at once; each reads and writes `_seen`.
        self._alerts_lock = asyncio.Lock()

    async def start(self) -> None:
        for sensor in self._sensors.values():
            self.add(sensor)
        self.add(self._alerts)
        if (stored := await self.store.get(SEEN)) is not None:
            try:
                self._seen = Seen.model_validate(stored)
            except ValidationError as err:
                self.log.warning("ignoring the stored alerts: %s", err)
        await self.poll()  # a cluster that cannot be reached fails the start
        await self.poll_alerts()
        self.every(self.settings.poll_seconds, self.poll, now=False)
        self.every(self.settings.alerts_poll_seconds, self.poll_alerts, now=False)

    async def stop(self) -> None:
        if self._own_http is not None:
            await self._own_http.aclose()

    async def poll(self) -> None:
        cpu = await self._cluster.query(CPU)
        memory = await self._cluster.query(MEMORY)
        pods = await self._cluster.pods()
        nodes = await self._cluster.nodes()
        self._set("cpu", round(cpu[0][1], 1) if cpu else None, "%")
        self._set("memory", round(memory[0][1], 1) if memory else None, "%")
        self._set("pods", sum(p.phase == "Running" for p in pods))
        self._set("pods_unhealthy", sum(not p.healthy for p in pods))
        self._set("nodes", sum(n.ready for n in nodes))

    def _set(self, local_id: str, value: int | float | None, unit: str | None = None) -> None:
        self._sensors[local_id].state = SensorState(value=value, unit=unit)

    async def poll_alerts(self) -> None:
        async with self._alerts_lock:
            ignored = set(self.settings.ignore_alerts)
            firing = [a for a in await self._cluster.alerts() if a.name not in ignored]
            new = [a for a in firing if a.id not in self._seen.firing]
            latest = max(new, key=lambda a: a.since) if new else self._seen.latest
            seen = Seen(firing=frozenset(a.id for a in firing), latest=latest)
            if seen != self._seen:
                await self.store.set(SEEN, seen.model_dump(mode="json"))
                self._seen = seen
            firing.sort(key=lambda a: (SEVERITY_ORDER.get(a.severity, 9), -a.since))
            self._alerts.state = AlertsState(alerts=firing, latest=latest)

    @action("Fetch the cluster's numbers and alerts now.", agent=False, timeout=30)
    async def refresh(self) -> None:
        await self.poll()
        await self.poll_alerts()

    @query("CPU use by namespace over time, in cores.", guests=True, timeout=15)
    async def cpu_by_namespace(self, range: ChartRange = "6h") -> SeriesData:
        return await self._by_namespace(CPU_BY_NS, range, scale=1.0, unit="cores")

    @query("Memory use by namespace over time, in GiB.", guests=True, timeout=15)
    async def memory_by_namespace(self, range: ChartRange = "6h") -> SeriesData:
        return await self._by_namespace(MEM_BY_NS, range, scale=2**-30, unit="GiB")

    async def _by_namespace(
        self, promql: str, range: ChartRange, *, scale: float, unit: str
    ) -> SeriesData:
        end = time.time()
        seconds = RANGE_SECONDS[range]
        step = max(seconds // POINTS, MIN_STEP)
        matrix = await self._cluster.query_range(promql, end - seconds, end, step)
        times, series = top_series(matrix, "namespace", TOP_NAMESPACES, scale)
        return SeriesData(unit=unit, times=times, series=series)

    @query("Pods that are not running and ready.", guests=True, timeout=15)
    async def unhealthy_pods(self) -> TableData:
        return unhealthy_table(await self._cluster.pods())

    @query(
        "Run a PromQL instant query against the cluster's Prometheus. Returns up to "
        f"{MAX_SAMPLES} series as {{labels, value}}. Read-only.",
        agent=True,
        ui=False,
        timeout=15,
    )
    async def query_prometheus(
        self, promql: Annotated[str, Field(min_length=1, max_length=2000)]
    ) -> Samples:
        vector = await self._cluster.query(promql)
        return Samples(
            samples=[Sample(labels=labels, value=value) for labels, value in vector[:MAX_SAMPLES]]
        )
