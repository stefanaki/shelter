"""Pages (§4.5): what each role gets of a plugin's pages, and pages refused when they start."""

import asyncio
import json
from collections.abc import Sequence
from pathlib import Path
from typing import Any, Literal

import pytest
from live import NOTES, WAIT, Running, call, receive_until, result, serve, synced
from shelter.hub import Hub
from shelter_core import (
    Connection,
    EntityType,
    Page,
    Plugin,
    Series,
    SeriesData,
    Settings,
    TableColumn,
    TableData,
    action,
    query,
)
from websockets.asyncio.client import ClientConnection


class Gauge(EntityType):
    value: float


type Variant = Literal["good", "missing", "action", "owner_query", "twice", "bad_id"]


class ClusterSettings(Settings):
    variant: Variant = "good"


class Cluster(Connection[ClusterSettings]):
    def __init__(self, *args: Any) -> None:
        super().__init__(*args)
        self._shown = ["cpu", "secrets"]
        self._broken = False

    async def start(self) -> None:
        self.entities.add("cpu", Gauge, "CPU", guests=True).set(Gauge(value=4.8))
        self.entities.add("secrets", Gauge, "Secrets").set(Gauge(value=1))

    def pages(self) -> Sequence[Page]:
        cluster = Page(
            "cluster",
            "Cluster",
            icon="cluster",
            guests=True,
            entities=self._shown,
            queries=["usage"],
        )
        admin = Page("admin", {"en": "Admin", "el": "Διαχείριση"}, queries=["usage", "pods"])
        if self._broken:
            return [Page("admin", "Admin", queries=["nodes"])]
        match self.settings.variant:
            case "good":
                return [cluster, admin]
            case "missing":
                return [Page("admin", "Admin", queries=["nodes"])]
            case "action":
                return [Page("admin", "Admin", queries=["show"])]
            case "owner_query":
                return [Page("cluster", "Cluster", guests=True, queries=["pods"])]
            case "twice":
                return [cluster, cluster]
            case "bad_id":
                return [Page("Cluster", "Cluster")]

    @query("CPU use over time.", guests=True)
    async def usage(self, hours: int = 6) -> SeriesData:
        return SeriesData(unit="%", times=[0, 60], series=[Series(name="cpu", values=[1, None])])

    @query("Pods that are not ready.")
    async def pods(self) -> TableData:
        return TableData(
            columns=[TableColumn(key="name", label={"en": "Pod"})], rows=[{"name": "web"}]
        )

    @action("Show an entity on the cluster page.")
    async def show(self, local_id: str) -> None:
        self.entities.add(local_id, Gauge, local_id.title(), guests=True).set(Gauge(value=0))
        self._shown.append(local_id)

    @action("Add an entity, then answer pages wrongly.")
    async def wreck(self, local_id: str) -> None:
        self.entities.add(local_id, Gauge, local_id.title(), guests=True).set(Gauge(value=0))
        self._broken = True


CLUSTER = Plugin("cluster", "Cluster", Cluster, types=[Gauge])


class Quiet(Connection[ClusterSettings]):
    """No entity guests may see: only its page shows it to them."""

    async def start(self) -> None:
        self.entities.add("secrets", Gauge, "Secrets").set(Gauge(value=1))

    def pages(self) -> Sequence[Page]:
        return [Page("status", "Status", guests=True, entities=["secrets"])]


QUIET = Plugin("quiet", "Quiet", Quiet, types=[Gauge])


async def until_status(hub: Hub, connection: str, status: str) -> str | None:
    async with asyncio.timeout(WAIT):
        while (info := await hub.connections.get(connection)).status != status:  # noqa: ASYNC110
            await asyncio.sleep(0.01)
    return info.problem


async def added(running: Running, plugin: str, connection: str, variant: Variant = "good") -> None:
    await running.hub.connections.add(plugin, {"variant": variant}, connection=connection)
    await until_status(running.hub, connection, "running")


async def slice_with(ws: ClientConnection, entity: str) -> dict[str, Any]:
    """The first `lab` connection message that has `entity`: older slices may still arrive."""
    while True:
        message = (await receive_until(ws, "connection", id="lab"))[-1]
        if entity in [e["id"] for e in message["entities"]]:
            return message


def pages_of(message: dict[str, Any], connection: str) -> list[dict[str, Any]]:
    return [p for p in message["pages"] if p["connection"] == connection]


async def test_an_owner_gets_every_page_of_a_running_connection(tmp_path: Path) -> None:
    async with serve(tmp_path, [NOTES, CLUSTER]) as running:
        await added(running, "cluster", "lab")
        ws, sync = await synced(running)
        async with ws:
            assert pages_of(sync, "lab") == [
                {
                    "id": "lab.cluster",
                    "connection": "lab",
                    "title": "Cluster",
                    "icon": "cluster",
                    "entities": ["lab.cpu", "lab.secrets"],
                    "queries": ["cluster.usage"],
                },
                {
                    "id": "lab.admin",
                    "connection": "lab",
                    "title": {"en": "Admin", "el": "Διαχείριση"},
                    "icon": None,
                    "entities": [],
                    "queries": ["cluster.usage", "cluster.pods"],
                },
            ]
            assert pages_of(sync, "notes") == []


async def test_a_guest_gets_guest_pages_with_only_the_entities_it_sees(tmp_path: Path) -> None:
    async with serve(tmp_path, [NOTES, CLUSTER]) as running:
        await added(running, "cluster", "lab")
        ws, sync = await synced(running, "guest")
        async with ws:
            (page,) = pages_of(sync, "lab")
            assert page["id"] == "lab.cluster"
            assert page["entities"] == ["lab.cpu"]
            usage = await result(ws, 1, "cluster.usage", hours=1)
            assert usage == {
                "kind": "series",
                "unit": "%",
                "times": [0, 60],
                "series": [{"name": "cpu", "values": [1, None]}],
            }
            refused = (await call(ws, 2, "cluster.pods"))[-1]
            assert refused["error"]["code"] == "permission_denied"


async def test_a_connection_slice_carries_its_pages_read_again(tmp_path: Path) -> None:
    async with serve(tmp_path, [NOTES, CLUSTER]) as running:
        await added(running, "cluster", "lab")
        owner, _ = await synced(running)
        guest, _ = await synced(running, "guest")
        async with owner, guest:
            await owner.send(
                json.dumps(
                    {"type": "call", "id": 1, "op": "cluster.show", "args": {"local_id": "memory"}}
                )
            )
            mine = await slice_with(owner, "lab.memory")
            seen = await slice_with(guest, "lab.memory")
            (page,) = seen["pages"]
            assert page["entities"] == ["lab.cpu", "lab.memory"]
            assert [p["id"] for p in mine["pages"]] == ["lab.cluster", "lab.admin"]
            assert mine["pages"][0]["entities"] == ["lab.cpu", "lab.secrets", "lab.memory"]

            await running.hub.connections.set_enabled("lab", False)
            gone = (await receive_until(guest, "connection", id="lab", connection=None))[-1]
            assert gone["pages"] == []


async def test_a_guest_page_shows_its_connection_to_guests(tmp_path: Path) -> None:
    async with serve(tmp_path, [NOTES, QUIET]) as running:
        await added(running, "quiet", "quiet")
        ws, sync = await synced(running, "guest")
        async with ws:
            assert "quiet" in [c["id"] for c in sync["connections"]]
            (page,) = pages_of(sync, "quiet")
            assert page["entities"] == []


@pytest.mark.parametrize(
    ("variant", "problem"),
    [
        ("missing", "no query 'nodes'"),
        ("action", "'show' is not a query"),
        ("owner_query", "guests cannot call cluster.pods"),
        ("twice", "two pages 'cluster'"),
        ("bad_id", "page id 'Cluster' must match"),
    ],
)
async def test_a_connection_with_a_wrong_page_fails_to_start(
    tmp_path: Path, variant: Variant, problem: str
) -> None:
    async with serve(tmp_path, [NOTES, CLUSTER]) as running:
        await running.hub.connections.add("cluster", {"variant": variant}, connection="lab")
        found = await until_status(running.hub, "lab", "error")
        assert found is not None and problem in found


async def test_pages_that_turn_wrong_while_running_keep_the_last_good_ones(
    tmp_path: Path,
) -> None:
    async with serve(tmp_path, [NOTES, CLUSTER]) as running:
        await added(running, "cluster", "lab")
        owner, sync = await synced(running)
        async with owner:
            before = pages_of(sync, "lab")
            await owner.send(
                json.dumps(
                    {"type": "call", "id": 1, "op": "cluster.wreck", "args": {"local_id": "disk"}}
                )
            )
            seen = await slice_with(owner, "lab.disk")
            assert seen["pages"] == before
            assert (await running.hub.connections.get("lab")).status == "running"
