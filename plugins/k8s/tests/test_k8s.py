"""The k8s plugin in a real hub, against a double of the Kubernetes API, with Prometheus and
Alertmanager behind its service proxy."""

import asyncio
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import httpx
import pytest
from live import NOTES, serve, synced
from shelter.caller import Caller
from shelter.config import Config, Paths
from shelter.connections import ConnectionInfo
from shelter.discovery import installed
from shelter.hub import Hub
from shelter_core import (
    InvalidArguments,
    OperationFailed,
    PermissionDenied,
    SeriesData,
    TableData,
)
from shelter_k8s import CPU, CPU_BY_NS, MEM_BY_NS, MEMORY, PLUGIN, K8sSettings, Samples
from shelter_k8s.types import Alerts, Sensor

WAIT = 5.0
OWNER = Caller("owner", "phone")
GUEST = Caller("guest", "tv")
SERVER = "https://k8s.test:6443"
SETTINGS = {"server": SERVER, "token": "sa-token"}
PROM = "/api/v1/namespaces/monitoring/services/kube-prometheus-kube-prome-prometheus:9090/proxy"
AM = "/api/v1/namespaces/monitoring/services/kube-prometheus-kube-prome-alertmanager:9093/proxy"
CA = """-----BEGIN CERTIFICATE-----
MIIBezCCASGgAwIBAgIUIddwM4vKvcToFlPapFvrD62iwlswCgYIKoZIzj0EAwIw
EjEQMA4GA1UEAwwHdGVzdC1jYTAgFw0yNjExMjAwNDMwMDRaGA8yMTI2MTAyNzA0
MzAwNFowEjEQMA4GA1UEAwwHdGVzdC1jYTBZMBMGByqGSM49AgEGCCqGSM49AwEH
A0IABD98LXgwSyKlgClwTLCVHkPjrEBMyXa7cG+woP4jdIg9TJ1Dyzeolmt1FfR4
hSOU5SGFK05UynO21vGIUIjdqaKjUzBRMB0GA1UdDgQWBBT/xjnL4c9jea0NVq+D
o0hLTJU6FzAfBgNVHSMEGDAWgBT/xjnL4c9jea0NVq+Do0hLTJU6FzAPBgNVHRMB
Af8EBTADAQH/MAoGCCqGSM49BAMCA0gAMEUCID4gGyHhiTi+8B3O7owEXP0q+Lt+
osYtAzozkx5todd/AiEAr56OSGAx5dB05mdNuA8DImn5mf+S5mrJ6PT/4nqgl+8=
-----END CERTIFICATE-----
"""

type Json = dict[str, Any]


def pod(
    name: str,
    phase: str = "Running",
    statuses: list[Json] | None = None,
    namespace: str = "apps",
    **status: Any,
) -> Json:
    ready: list[Json] = [{"ready": True, "restartCount": 0, "state": {"running": {}}}]
    return {
        "metadata": {
            "namespace": namespace,
            "name": name,
            "creationTimestamp": "2026-11-17T00:00:00Z",
        },
        "status": {
            "phase": phase,
            "containerStatuses": ready if statuses is None else statuses,
            **status,
        },
    }


def alert(fingerprint: str, name: str, severity: str, starts: str, **labels: str) -> Json:
    return {
        "fingerprint": fingerprint,
        "labels": {"alertname": name, "severity": severity, **labels},
        "annotations": {"description": "long", "summary": f"{name} summary"},
        "startsAt": starts,
    }


WATCHDOG = alert("0000", "Watchdog", "none", "2026-11-01T00:00:00Z")


def series(namespace: str | None, values: list[tuple[float, float]]) -> Json:
    metric = {"namespace": namespace} if namespace else {}
    return {"metric": metric, "values": [[t, str(v)] for t, v in values]}


class Kubernetes:
    """The Kubernetes API double: answers from its fields and keeps every request."""

    def __init__(self) -> None:
        self.requests: list[httpx.Request] = []
        self.pods: list[Json] = [
            pod("web"),
            pod(
                "worker",
                statuses=[
                    {"ready": True, "restartCount": 0, "state": {"running": {}}},
                    {
                        "ready": False,
                        "restartCount": 41,
                        "state": {"waiting": {"reason": "CrashLoopBackOff"}},
                    },
                ],
            ),
            pod(
                "oom",
                statuses=[
                    {
                        "ready": False,
                        "restartCount": 1,
                        "state": {"running": {}},
                        "lastState": {"terminated": {"reason": "OOMKilled"}},
                    }
                ],
            ),
            pod(
                "queued",
                "Pending",
                [],
                namespace="batch",
                conditions=[{"status": "False", "reason": "Unschedulable"}],
            ),
            pod(
                "job",
                "Succeeded",
                [{"ready": False, "state": {"terminated": {"reason": "Completed"}}}],
            ),
        ]
        self.nodes = [("talos-a", "True"), ("talos-b", "False")]
        self.alerts: list[Json] = [
            WATCHDOG,
            alert(
                "f00d", "KubePodCrashLooping", "warning", "2026-11-20T10:00:00Z", namespace="apps"
            ),
        ]
        self.vectors: dict[str, Json] = {
            CPU: {"resultType": "vector", "result": [{"metric": {}, "value": [0, "18.44"]}]},
            MEMORY: {"resultType": "scalar", "result": [0, "52.06"]},
        }
        self.matrix: list[Json] = []
        self.denied = False
        self.down = False

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if self.down:
            raise httpx.ConnectError("connection refused", request=request)
        if self.denied or request.headers.get("Authorization") != "Bearer sa-token":
            return httpx.Response(403, json={"kind": "Status", "reason": "Forbidden"})
        path, params = request.url.path, request.url.params
        if request.url.host != "k8s.test":
            return httpx.Response(404)
        match path:
            case "/api/v1/pods":
                return httpx.Response(200, json={"items": self.pods})
            case "/api/v1/nodes":
                return httpx.Response(200, json={"items": [self._node(*n) for n in self.nodes]})
            case _ if path == f"{AM}/api/v2/alerts":
                return httpx.Response(200, json=self.alerts)
            case _ if path == f"{PROM}/api/v1/query":
                return self._query(params["query"])
            case _ if path == f"{PROM}/api/v1/query_range":
                data = {"resultType": "matrix", "result": self.matrix}
                return httpx.Response(200, json={"status": "success", "data": data})
            case _:
                return httpx.Response(404)

    def _query(self, promql: str) -> httpx.Response:
        if promql == "up{":
            body = {"status": "error", "errorType": "bad_data", "error": "unexpected end of input"}
            return httpx.Response(400, json=body)
        if promql == "up":
            result = [{"metric": {"job": f"j{i}"}, "value": [0, "1"]} for i in range(60)]
            data = {"resultType": "vector", "result": result}
        else:
            data = self.vectors[promql]
        return httpx.Response(200, json={"status": "success", "data": data})

    @staticmethod
    def _node(name: str, ready: str) -> Json:
        return {
            "metadata": {"name": name},
            "status": {"conditions": [{"type": "Ready", "status": ready}]},
        }


@pytest.fixture
def cluster() -> Kubernetes:
    return Kubernetes()


@pytest.fixture
async def hub(tmp_path: Path, cluster: Kubernetes) -> AsyncIterator[Hub]:
    paths = Paths(tmp_path / "config", tmp_path / "data", tmp_path / "run")
    hub = Hub(
        config=Config(), paths=paths, plugins=[PLUGIN], transport=httpx.MockTransport(cluster)
    )
    async with hub.running():
        yield hub


async def settled(hub: Hub) -> ConnectionInfo:
    async with asyncio.timeout(WAIT):
        while (info := await hub.connections.get("k8s")).status == "starting":  # noqa: ASYNC110
            await asyncio.sleep(0.01)
    return info


async def running(hub: Hub) -> None:
    await hub.connections.add("k8s", SETTINGS)
    assert (await settled(hub)).status == "running"


def sensor(hub: Hub, local_id: str) -> Sensor:
    state = hub.state.get(f"k8s.{local_id}")
    assert state is not None
    assert isinstance(state.value, Sensor)
    return state.value


def alerts(hub: Hub) -> Alerts:
    state = hub.state.get("k8s.alerts")
    assert state is not None
    assert isinstance(state.value, Alerts)
    return state.value


async def restart(hub: Hub) -> None:
    await hub.connections.set_enabled("k8s", False)
    await hub.connections.set_enabled("k8s", True)
    async with asyncio.timeout(WAIT):
        while (await hub.connections.get("k8s")).status != "running":  # noqa: ASYNC110
            await asyncio.sleep(0.01)


async def refresh(hub: Hub) -> None:
    await hub.operations.run("k8s.refresh", {}, OWNER)


async def test_polling_sets_the_headline_numbers(hub: Hub, cluster: Kubernetes) -> None:
    await running(hub)

    assert sensor(hub, "cpu") == Sensor(value=18.4, unit="%")
    assert sensor(hub, "memory") == Sensor(value=52.1, unit="%")
    assert sensor(hub, "pods").value == 3  # Running, ready or not
    assert sensor(hub, "pods_unhealthy").value == 3
    assert sensor(hub, "nodes").value == 1
    assert sensor(hub, "cpu").describe() == "18.4 %"
    first = cluster.requests[0]
    assert first.headers["Authorization"] == "Bearer sa-token"
    assert first.url.host == "k8s.test"

    cluster.nodes.append(("talos-c", "True"))
    await refresh(hub)
    assert sensor(hub, "nodes").value == 2
    with pytest.raises(PermissionDenied):
        await hub.operations.run("k8s.refresh", {}, GUEST)


async def test_alerts_skip_ignored_ones_and_sort_by_severity_then_newest(
    hub: Hub, cluster: Kubernetes
) -> None:
    cluster.alerts += [
        alert("a", "InfoThing", "info", "2026-11-20T11:00:00Z"),
        alert("b", "NodeDown", "critical", "2026-11-20T09:00:00Z"),
        alert("c", "DiskFilling", "warning", "2026-11-20T12:00:00Z"),
    ]
    await running(hub)

    value = alerts(hub)
    assert [a.name for a in value.alerts] == [
        "NodeDown",
        "DiskFilling",
        "KubePodCrashLooping",
        "InfoThing",
    ]
    crash = value.alerts[2]
    assert (crash.id, crash.summary, crash.namespace) == (
        "f00d",
        "KubePodCrashLooping summary",
        "apps",
    )
    assert crash.since == 1795168800.0
    assert value.describe().startswith(
        "4 firing; NodeDown (critical): NodeDown summary; DiskFilling (warning)"
    )
    assert (value.firing, value.critical) == (4, 1)
    restored = Alerts.model_validate(value.model_dump() | {"firing": 0, "critical": 0})
    assert (restored.firing, restored.critical) == (4, 1)
    assert Alerts.model_validate({"alerts": tuple(value.alerts[:2])}).firing == 2


async def test_latest_is_the_alert_that_fired_last_and_a_resolve_keeps_it(
    hub: Hub, cluster: Kubernetes
) -> None:
    await running(hub)
    first = alerts(hub).latest
    assert first is not None
    assert first.id == "f00d"

    # It started earlier than f00d, but fired after the last poll.
    cluster.alerts.append(alert("beef", "NodeDown", "critical", "2026-11-20T09:00:00Z"))
    await refresh(hub)
    latest = alerts(hub).latest
    assert latest is not None
    assert (latest.id, latest.summary) == ("beef", "NodeDown summary")

    cluster.alerts = [WATCHDOG]
    await refresh(hub)
    assert alerts(hub).alerts == []
    assert alerts(hub).latest == latest
    assert alerts(hub).describe() == "none firing"
    assert (alerts(hub).firing, alerts(hub).critical) == (0, 0)


async def test_series_queries_keep_the_top_namespaces_and_sum_the_rest(
    hub: Hub, cluster: Kubernetes
) -> None:
    await running(hub)
    cluster.matrix = [
        series(f"ns{i}", [(0.0, float(10 - i)), (60.0, float(10 - i))]) for i in range(7)
    ] + [
        series("gappy", [(0.0, 20.0)]),
        series(None, [(60.0, 0.5)]),
    ]

    cpu = await hub.operations.run("k8s.cpu_by_namespace", {"range": "1h"}, GUEST)

    assert isinstance(cpu, SeriesData)
    assert cpu.unit == "cores"
    assert cpu.times == [0.0, 60.0]
    assert [(s.name, s.values) for s in cpu.series] == [
        ("gappy", [20.0, None]),
        ("ns0", [10.0, 10.0]),
        ("ns1", [9.0, 9.0]),
        ("ns2", [8.0, 8.0]),
        ("ns3", [7.0, 7.0]),
        ("ns4", [6.0, 6.0]),
        ("other", [9.0, 9.5]),  # ns5, ns6 and the series without a namespace
    ]
    params = cluster.requests[-1].url.params
    assert params["query"] == CPU_BY_NS
    assert float(params["end"]) - float(params["start"]) == 3600
    assert params["step"] == "15"

    cluster.matrix = [series("apps", [(0.0, 2.0**31)])]
    memory = await hub.operations.run("k8s.memory_by_namespace", {"range": "7d"}, GUEST)
    assert isinstance(memory, SeriesData)
    assert (memory.unit, memory.series[0].values) == ("GiB", [2.0])
    params = cluster.requests[-1].url.params
    assert (params["query"], params["step"]) == (MEM_BY_NS, "2520")


async def test_a_range_outside_the_choices_is_refused(hub: Hub) -> None:
    await running(hub)

    with pytest.raises(InvalidArguments, match="range"):
        await hub.operations.run("k8s.cpu_by_namespace", {"range": "2y"}, GUEST)


async def test_unhealthy_pods_name_the_most_telling_reason(hub: Hub) -> None:
    await running(hub)

    table = await hub.operations.run("k8s.unhealthy_pods", {}, GUEST)

    assert isinstance(table, TableData)
    assert [c.key for c in table.columns] == ["namespace", "name", "status", "restarts"]
    assert table.rows == [
        {"namespace": "apps", "name": "oom", "status": "OOMKilled", "restarts": 1},
        {"namespace": "apps", "name": "worker", "status": "CrashLoopBackOff", "restarts": 41},
        {"namespace": "batch", "name": "queued", "status": "Unschedulable", "restarts": 0},
    ]


async def test_query_prometheus_is_an_owner_agent_tool_with_the_reason_for_a_bad_query(
    hub: Hub,
) -> None:
    await running(hub)
    spec = PLUGIN.operations["k8s.query_prometheus"]
    assert (spec.meta.agent, spec.meta.ui, spec.meta.guests) == (True, False, False)

    result = await hub.operations.run("k8s.query_prometheus", {"promql": "up"}, OWNER)

    assert isinstance(result, Samples)
    assert len(result.samples) == 50
    assert result.samples[0].model_dump() == {"labels": {"job": "j0"}, "value": 1.0}
    with pytest.raises(InvalidArguments, match="unexpected end of input"):
        await hub.operations.run("k8s.query_prometheus", {"promql": "up{"}, OWNER)
    with pytest.raises(PermissionDenied):
        await hub.operations.run("k8s.query_prometheus", {"promql": "up"}, GUEST)


async def test_a_refused_token_fails_the_start_with_a_plain_message(
    hub: Hub, cluster: Kubernetes
) -> None:
    cluster.denied = True

    await hub.connections.add("k8s", SETTINGS)

    info = await settled(hub)
    assert info.status == "error"
    assert info.problem is not None
    assert "access denied (403)" in info.problem


async def test_an_unexpected_answer_fails_with_a_plain_message(
    hub: Hub, cluster: Kubernetes
) -> None:
    cluster.pods = [{"status": {}}]

    await hub.connections.add("k8s", SETTINGS)

    info = await settled(hub)
    assert info.status == "error"
    assert info.problem is not None
    assert "unexpected answer from the Kubernetes API" in info.problem


async def test_an_unreachable_cluster_fails_a_refresh(hub: Hub, cluster: Kubernetes) -> None:
    await running(hub)
    cluster.down = True

    with pytest.raises(OperationFailed, match="the cluster cannot be reached: connection refused"):
        await refresh(hub)


def test_settings_take_a_ca_certificate_and_refuse_anything_else() -> None:
    assert K8sSettings.model_validate({**SETTINGS, "ca_cert": CA}).ca_cert == CA
    assert K8sSettings.model_validate({**SETTINGS, "ca_cert": ""}).ca_cert is None
    with pytest.raises(ValueError, match="not a PEM certificate"):
        K8sSettings.model_validate({**SETTINGS, "ca_cert": "-----BEGIN CERTIFICATE-----\nno"})
    with pytest.raises(ValueError, match="prometheus"):
        K8sSettings.model_validate({**SETTINGS, "prometheus": "prometheus:9090"})


async def test_the_cluster_page_reaches_a_guest_in_sync(
    tmp_path: Path, cluster: Kubernetes
) -> None:
    async with serve(tmp_path, [NOTES, PLUGIN], transport=httpx.MockTransport(cluster)) as live:
        await live.hub.connections.add("k8s", SETTINGS)
        await settled(live.hub)
        ws, sync = await synced(live, "guest")
        async with ws:
            (page,) = [p for p in sync["pages"] if p["connection"] == "k8s"]
            assert page == {
                "id": "k8s.cluster",
                "connection": "k8s",
                "title": {"en": "Cluster", "el": "Cluster"},
                "icon": "server",
                "entities": [
                    "k8s.cpu",
                    "k8s.memory",
                    "k8s.pods",
                    "k8s.pods_unhealthy",
                    "k8s.nodes",
                    "k8s.alerts",
                ],
                "queries": [
                    "k8s.cpu_by_namespace",
                    "k8s.memory_by_namespace",
                    "k8s.unhealthy_pods",
                ],
            }
            shown = {e["id"] for e in sync["entities"]}
            assert set(page["entities"]) <= shown


def test_the_hub_finds_the_plugin() -> None:
    assert PLUGIN in installed()


async def test_a_restart_keeps_latest_while_no_new_alert_fires(
    hub: Hub, cluster: Kubernetes
) -> None:
    await running(hub)
    cluster.alerts.append(alert("beef", "NodeDown", "critical", "2026-11-20T09:00:00Z"))
    await refresh(hub)

    await restart(hub)
    latest = alerts(hub).latest
    assert latest is not None
    assert latest.id == "beef"  # f00d started later, but fired first

    cluster.alerts.append(alert("cafe", "DiskFilling", "warning", "2026-11-20T08:00:00Z"))
    await restart(hub)
    latest = alerts(hub).latest
    assert latest is not None
    assert latest.id == "cafe"
