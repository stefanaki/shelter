import asyncio
from pathlib import Path
from typing import ClassVar

import pytest
from pydantic import Field, JsonValue, field_validator
from shelter.db import ConnectionRows, Database, StoredConnection
from shelter.supervisor import Backoff
from shelter_core import (
    Connection,
    ConnectionUnavailable,
    Entity,
    NotFound,
    PermissionDenied,
    Plugin,
    PluginContractError,
    Secret,
    Settings,
    State,
    action,
    query,
)
from supervision import GUEST, QUICK, SupervisedHub, supervising, until


class LampState(State):
    on: bool


class Lamp(Entity[LampState], package="hello"):
    def __init__(self, local_id: str, *, guests: bool = False, fresh: bool = True) -> None:
        """`fresh`: it starts off; else from its last state."""
        super().__init__(local_id, name=local_id.title(), guests=guests)
        if fresh:
            self.state = LampState(on=False)

    @action("Switch a lamp", guests=True)
    async def switch(self, on: bool) -> None:
        self.update(on=on)


class MeterState(State):
    count: int


class Meter(Entity[MeterState], package="hello"):
    def __init__(self, local_id: str) -> None:
        super().__init__(local_id, name=local_id.title())
        self.state = MeterState(count=0)


class Alien(Entity[MeterState], package="hello"):
    pass


class HelloSettings(Settings):
    token: Secret[str] | None = None
    # Starts that fail before one succeeds; counted in the store, so across attempts.
    fail_starts: int = 0
    hang: bool = False
    crash_soon: bool = False
    problem: str | None = None
    poll_seconds: float = Field(default=0.01, gt=0)
    poll_now: bool = True
    # It adds the desk alone, from its last state.
    only_desk: bool = False


class Hello(Connection[HelloSettings]):
    # What `complain` said is wrong, while it runs.
    complaint: str | None = None

    async def start(self) -> None:
        starts = await self.count("starts")
        if starts <= self.settings.fail_starts:
            raise RuntimeError(f"start {starts} failed")
        if self.settings.hang:
            await asyncio.sleep(10)
        if self.settings.only_desk:
            self.add(Lamp("desk", guests=True, fresh=False)).update()
            return
        self.add(Lamp("desk", guests=True))
        self.add(Lamp("hall"))
        self.meter = self.add(Meter("meter"))
        self.broken = False
        self.polls = 0
        self.every(self.settings.poll_seconds, self.poll, now=self.settings.poll_now)
        if self.settings.crash_soon:
            self.spawn(self.crash_later())

    async def crash_later(self) -> None:
        await asyncio.sleep(0.001)
        raise RuntimeError("gone")

    async def count(self, key: str) -> int:
        value = await self.store.get(key)
        value = (value if isinstance(value, int) else 0) + 1
        await self.store.set(key, value)
        return value

    async def poll(self) -> None:
        if self.broken:
            raise OSError("sensor gone")
        self.polls += 1
        self.meter.update(count=self.polls)

    async def stop(self) -> None:
        await self.count("stops")

    async def health(self) -> str | None:
        if self.settings.problem == "raise":
            raise OSError("no answer")
        return self.complaint or self.settings.problem

    @action("Crash")
    async def crash(self) -> None:
        async def boom() -> None:
            raise RuntimeError("boom")

        self.spawn(boom())

    @action("Break polling")
    async def break_poll(self, broken: bool) -> None:
        self.broken = broken

    @action("Say what is wrong")
    async def complain(self, problem: str | None) -> None:
        self.complaint = problem

    @action("Rotate the token")
    async def rotate(self, token: str) -> None:
        await self.save_settings(token=token)

    @action("Poll at another rate")
    async def set_poll(self, seconds: float) -> None:
        await self.save_settings(poll_seconds=seconds)

    @query("The token")
    async def token(self) -> str | None:
        return self.settings.token.get_secret_value() if self.settings.token else None

    @action("Add an entity of a type the plugin does not list")
    async def add_alien(self) -> None:
        self.add(Alien("alien", name="Alien"))

    @action("Remove an entity")
    async def forget(self, local_id: str) -> None:
        self.remove(local_id)


class PickySettings(Settings):
    mode: str = "on"

    @field_validator("mode")
    @classmethod
    def known(cls, mode: str) -> str:
        return {"on": "on"}[mode]


class Picky(Connection[PickySettings]):
    async def start(self) -> None:
        pass


class LeakySettings(Settings):
    in_job: bool = False
    stop_seconds: float = 0.0


class Leaky(Connection[LeakySettings]):
    """Its loop raises when it is cancelled, as a socket that fails to close."""

    async def start(self) -> None:
        if self.settings.in_job:
            self.every(0.001, self.leak)
        else:
            self.spawn(self.leak())

    async def leak(self) -> None:
        try:
            await asyncio.sleep(100)
        except asyncio.CancelledError:
            raise OSError("socket close failed") from None

    async def stop(self) -> None:
        await asyncio.sleep(self.settings.stop_seconds)


HELLO = Plugin("hello", "Hello", Hello, types=[Lamp, Meter])
PICKY = Plugin("picky", "Picky", Picky)
SLOW = Plugin("slow", "Slow", Hello, types=[Lamp, Meter], start_timeout=0.05)
LEAKY = Plugin("leaky", "Leaky", Leaky)


class SoloSettings(Settings):
    # Its start waits for `Solo.gate` after its check.
    hold: bool = False


class Solo(Connection[SoloSettings]):
    """A plugin that makes sense only once."""

    gate: ClassVar[asyncio.Event] = asyncio.Event()
    checked: ClassVar[set[str]] = set()

    async def start(self) -> None:
        plugins = self.hub.catalog.plugins()
        active = next(p.connections for p in plugins if p.id == "solo")
        if active[0] != self.id:
            raise ConnectionUnavailable(f"{active[0]} runs")
        Solo.checked.add(self.id)
        if self.settings.hold:
            await Solo.gate.wait()


@pytest.fixture(autouse=True)
def solo_gate() -> None:
    Solo.gate = asyncio.Event()
    Solo.checked = set()


async def checked(connection: str) -> None:
    async def passed() -> bool:
        return connection in Solo.checked

    await until(passed)


SOLO = Plugin("solo", "Solo", Solo)
PLUGINS = [HELLO, PICKY, SLOW, LEAKY, SOLO]


async def stored(hub: SupervisedHub, connection: str, key: str) -> JsonValue:
    return await hub.store(connection).get(key)


async def store_rows(tmp_path: Path, *rows: StoredConnection) -> None:
    """Rows written before the hub starts, as an earlier version of a plugin left them."""
    database = await Database.open(tmp_path / "shelter.db")
    for row in rows:
        await ConnectionRows(database, lambda: 1.0).add(row)
    await database.close()


async def hello(hub: SupervisedHub, settings: dict[str, JsonValue] | None = None) -> None:
    await hub.supervisor.add("hello", settings or {}, connection="home")
    await hub.until_status("home", "running")


async def test_a_started_connection_has_its_entities_and_operations(tmp_path: Path) -> None:
    async with supervising(tmp_path, PLUGINS) as hub:
        await hello(hub)

        await hub.call("home.desk", "hello.lamp.switch", {"on": True})

        desk = hub.registry.state("home.desk")
        assert desk is not None and (desk.value, desk.status) == (LampState(on=True), "live")
        assert (await hub.supervisor.health("home")).level == "ok"


async def test_an_owner_override_decides_guest_visibility(tmp_path: Path) -> None:
    async with supervising(tmp_path, PLUGINS) as hub:
        await hello(hub)

        await hub.supervisor.set_guests("home.desk", False)
        await hub.supervisor.set_guests("home.hall", True)

        await hub.call("home.hall", "hello.lamp.switch", {"on": True}, GUEST)
        with pytest.raises(PermissionDenied):
            await hub.call("home.desk", "hello.lamp.switch", {"on": True}, GUEST)


async def test_a_failing_start_is_retried_until_it_succeeds(tmp_path: Path) -> None:
    async with supervising(tmp_path, PLUGINS) as hub:
        await hello(hub, {"fail_starts": 2})

        assert await stored(hub, "home", "starts") == 3
        # `stop` runs after a failed start too, to release what it took.
        assert await stored(hub, "home", "stops") == 2


async def test_a_failed_first_start_leaves_the_restored_entities_offline(
    tmp_path: Path,
) -> None:
    async with supervising(tmp_path, PLUGINS) as hub:
        await hello(hub)
        await hub.call("home.desk", "hello.lamp.switch", {"on": True})
        await hub.supervisor.change("home", {"fail_starts": 100})

    slow = Backoff(base=10.0, max=10.0)
    async with supervising(tmp_path, PLUGINS, backoff=slow) as hub:
        restored = hub.registry.state("home.desk")
        assert restored is not None and restored.status == "restored"

        await hub.until_status("home", "error")

        desk = hub.registry.state("home.desk")
        assert desk is not None
        assert (desk.value, desk.status) == (restored.value, "offline")
        assert "home.desk" in [e.id for e in hub.registry.entities()]

        # A few more starts fail; then one adds the desk alone.
        starts = await stored(hub, "home", "starts")
        assert isinstance(starts, int)
        failing = starts + 3
        await hub.supervisor.change("home", {"fail_starts": failing, "only_desk": True})

    async with supervising(tmp_path, PLUGINS, backoff=QUICK) as hub:
        await hub.until_status("home", "running")
        assert await stored(hub, "home", "starts") == failing + 1

        desk = hub.registry.state("home.desk")
        assert desk is not None and (desk.value, desk.status) == (LampState(on=True), "live")
        assert [e.id for e in hub.registry.entities()] == ["home.desk"]
        assert hub.registry.state("home.hall") is None
        assert hub.registry.state("home.meter") is None


async def test_a_start_that_takes_too_long_fails(tmp_path: Path) -> None:
    async with supervising(tmp_path, PLUGINS) as hub:
        await hub.supervisor.add("slow", {"hang": True})
        await hub.until_status("slow", "error")

        health = await hub.supervisor.health("slow")
        assert health.level == "error"
        assert health.problem is not None and "timed out" in health.problem


async def test_a_crash_takes_the_connection_down_until_it_restarts(tmp_path: Path) -> None:
    async with supervising(tmp_path, PLUGINS, backoff=Backoff(base=0.3, max=0.3)) as hub:
        await hello(hub)

        await hub.call("home", "hello.crash")
        await hub.until_status("home", "error")

        assert (await hub.supervisor.get("home")).problem == "crashed: boom"
        desk = hub.registry.state("home.desk")
        assert desk is not None and desk.status == "offline"
        assert await stored(hub, "home", "stops") == 1
        with pytest.raises(ConnectionUnavailable):
            await hub.call("home.desk", "hello.lamp.switch", {"on": True})

        await hub.until_status("home", "running")
        desk = hub.registry.state("home.desk")
        assert desk is not None and desk.status == "live"
        assert await stored(hub, "home", "starts") == 2


async def test_a_connection_that_keeps_crashing_backs_off(tmp_path: Path) -> None:
    async with supervising(tmp_path, PLUGINS, backoff=Backoff(base=0.02, max=1)) as hub:
        await hub.supervisor.add("hello", {"crash_soon": True}, connection="home")
        await asyncio.sleep(0.4)

        # Gaps of 0.02, 0.04, 0.08, 0.16 s: five starts at most. Without backoff, about 20.
        starts = await stored(hub, "home", "starts")
        assert isinstance(starts, int) and 3 <= starts <= 5


async def test_a_crash_leaves_other_connections_running(tmp_path: Path) -> None:
    async with supervising(tmp_path, PLUGINS) as hub:
        await hello(hub)
        await hub.supervisor.add("hello", {}, connection="cabin")
        await hub.until_status("cabin", "running")

        await hub.call("home", "hello.crash")

        async def restarted() -> bool:
            return await stored(hub, "home", "starts") == 2

        await until(restarted)
        assert await stored(hub, "cabin", "starts") == 1
        assert await hub.status("cabin") == "running"
        await hub.call("cabin.desk", "hello.lamp.switch", {"on": True})


async def test_saved_settings_reach_the_connection_and_outlive_a_restart(tmp_path: Path) -> None:
    async with supervising(tmp_path, PLUGINS) as hub:
        await hello(hub, {"token": "old"})

        await hub.call("home", "hello.rotate", {"token": "new"})

        assert await hub.call("home", "hello.token") == "new"
        row = await hub.rows.get("home")
        assert row is not None
        assert row.settings == HelloSettings.model_validate({"token": "new"}).stored()
        await hub.call("home", "hello.crash")

        async def restarted() -> bool:
            return await stored(hub, "home", "starts") == 2

        await until(restarted)
        await hub.until_status("home", "running")
        assert await hub.call("home", "hello.token") == "new"


async def test_invalid_saved_settings_are_refused(tmp_path: Path) -> None:
    async with supervising(tmp_path, PLUGINS) as hub:
        await hello(hub)

        with pytest.raises(PluginContractError, match="poll_seconds"):
            await hub.call("home", "hello.set_poll", {"seconds": -1})

        row = await hub.rows.get("home")
        assert row is not None and row.settings["poll_seconds"] == 0.01


async def test_invalid_stored_settings_are_an_error_without_a_retry(tmp_path: Path) -> None:
    await store_rows(tmp_path, StoredConnection("home", "hello", True, {"fail_starts": "x"}, {}))

    async with supervising(tmp_path, PLUGINS) as hub:
        await hub.until_status("home", "error")
        await asyncio.sleep(0.05)

        problem = (await hub.supervisor.get("home")).problem
        assert problem is not None and "fail_starts" in problem
        assert await stored(hub, "home", "starts") is None


async def test_invalid_stored_settings_leave_the_restored_entities_offline(
    tmp_path: Path,
) -> None:
    async with supervising(tmp_path, PLUGINS) as hub:
        await hello(hub)
    database = await Database.open(tmp_path / "shelter.db")
    try:
        await ConnectionRows(database, lambda: 1.0).save_settings("home", {"fail_starts": "x"})
    finally:
        await database.close()

    async with supervising(tmp_path, PLUGINS) as hub:
        await hub.until_status("home", "error")

        desk = hub.registry.state("home.desk")
        assert desk is not None and desk.status == "offline"


async def test_a_settings_validator_that_raises_does_not_stop_the_others(tmp_path: Path) -> None:
    await store_rows(
        tmp_path,
        StoredConnection("picky", "picky", True, {"mode": "off"}, {}),
        StoredConnection("home", "hello", True, {}, {}),
    )

    async with supervising(tmp_path, PLUGINS) as hub:
        await hub.until_status("picky", "error")
        await hub.until_status("home", "running")

        assert (await hub.supervisor.get("picky")).problem == "invalid settings: 'off'"


async def test_a_failing_job_degrades_health_until_it_passes(tmp_path: Path) -> None:
    async with supervising(tmp_path, PLUGINS) as hub:
        await hello(hub)

        await hub.call("home", "hello.break_poll", {"broken": True})

        health = await hub.until_health("home", lambda h: h.level == "degraded")
        assert health.problem == "poll: sensor gone"
        assert await hub.status("home") == "running"
        await hub.call("home", "hello.break_poll", {"broken": False})
        await hub.until_health("home", lambda h: h.level == "ok")


async def heard_of(heard: list[str], connection: str, times: int = 1) -> None:
    async def told() -> bool:
        return heard.count(connection) >= times

    await until(told)


async def test_a_job_that_begins_to_fail_or_passes_again_tells_the_listeners(
    tmp_path: Path,
) -> None:
    async with supervising(tmp_path, PLUGINS) as hub:
        await hello(hub)
        assert (await hub.supervisor.health("home")).level == "ok"
        heard: list[str] = []
        hub.supervisor.watch(heard.append)

        await hub.call("home", "hello.break_poll", {"broken": True})
        await heard_of(heard, "home")
        assert (await hub.supervisor.health("home")).level == "degraded"
        # The job fails on, with the same problem: nothing more to tell.
        await asyncio.sleep(0.05)
        assert heard == ["home"]

        await hub.call("home", "hello.break_poll", {"broken": False})
        await heard_of(heard, "home", times=2)
        assert (await hub.supervisor.health("home")).level == "ok"


async def test_a_health_that_changes_on_its_own_reaches_the_listeners(tmp_path: Path) -> None:
    async with supervising(tmp_path, PLUGINS, health_every=0.01) as hub:
        await hello(hub)
        assert (await hub.supervisor.health("home")).level == "ok"
        heard: list[str] = []
        hub.supervisor.watch(heard.append)

        await hub.call("home", "hello.complain", {"problem": "no account"})

        await heard_of(heard, "home")
        health = await hub.supervisor.health("home")
        assert (health.level, health.problem) == ("degraded", "no account")
        await asyncio.sleep(0.05)
        assert heard == ["home"]


async def test_a_health_read_that_differs_from_the_last_tells_the_listeners(
    tmp_path: Path,
) -> None:
    async with supervising(tmp_path, PLUGINS) as hub:
        await hello(hub)
        assert (await hub.supervisor.health("home")).level == "ok"
        heard: list[str] = []
        hub.supervisor.watch(heard.append)
        await hub.call("home", "hello.complain", {"problem": "no account"})

        assert (await hub.supervisor.health("home")).level == "degraded"
        assert heard == ["home"]
        await hub.supervisor.health("home")
        assert heard == ["home"]


async def test_a_status_change_is_told_once_though_it_changes_the_health(tmp_path: Path) -> None:
    async with supervising(tmp_path, PLUGINS) as hub:
        await hello(hub)
        assert (await hub.supervisor.health("home")).level == "ok"
        heard: list[str] = []
        hub.supervisor.watch(heard.append)

        await hub.supervisor.set_enabled("home", False)
        told = len(heard)
        assert (await hub.supervisor.health("home")).level == "error"

        assert len(heard) == told


@pytest.mark.parametrize(("now", "polls"), [(True, 1), (False, 0)])
async def test_a_job_runs_at_once_unless_it_waits_for_its_interval(
    tmp_path: Path, now: bool, polls: int
) -> None:
    async with supervising(tmp_path, PLUGINS) as hub:
        await hello(hub, {"poll_seconds": 60, "poll_now": now})
        await asyncio.sleep(0.05)

        meter = hub.registry.state("home.meter")
        assert meter is not None and meter.value == MeterState(count=polls)


async def test_the_plugin_reports_its_own_problem(tmp_path: Path) -> None:
    async with supervising(tmp_path, PLUGINS) as hub:
        await hello(hub, {"problem": "no account"})

        health = await hub.supervisor.health("home")
        assert (health.level, health.problem) == ("degraded", "no account")


async def test_a_failing_health_check_is_an_error(tmp_path: Path) -> None:
    async with supervising(tmp_path, PLUGINS) as hub:
        await hello(hub, {"problem": "raise"})

        health = await hub.supervisor.health("home")
        assert (health.level, health.problem) == ("error", "health check failed: no answer")


async def test_stop_ends_background_work_and_takes_the_connection_down(tmp_path: Path) -> None:
    async with supervising(tmp_path, PLUGINS) as hub:
        await hello(hub)

        await hub.supervisor.set_enabled("home", False)

        meter = hub.registry.state("home.meter")
        await asyncio.sleep(0.05)
        assert hub.registry.state("home.meter") == meter
        assert meter is not None and meter.status == "offline"
        assert await stored(hub, "home", "stops") == 1
        with pytest.raises(ConnectionUnavailable):
            await hub.call("home.desk", "hello.lamp.switch", {"on": True})


async def test_a_status_changes_once_the_connection_s_entities_are_offline(
    tmp_path: Path,
) -> None:
    async with supervising(tmp_path, PLUGINS, backoff=Backoff(base=0.3, max=0.3)) as hub:
        await hello(hub)
        desk: list[str | None] = []

        def heard(_: str) -> None:
            state = hub.registry.state("home.desk")
            desk.append(None if state is None else state.status)

        hub.supervisor.watch(heard)

        await hub.call("home", "hello.crash")
        await hub.until_status("home", "error")
        assert desk[0] == "offline"

        await hub.until_status("home", "running")
        desk.clear()
        await hub.supervisor.set_enabled("home", False)
        assert desk[0] == "offline"


@pytest.mark.parametrize("in_job", [False, True], ids=["spawned", "job"])
async def test_a_task_that_raises_when_cancelled_still_stops(tmp_path: Path, in_job: bool) -> None:
    async with supervising(tmp_path, PLUGINS) as hub:
        await hub.supervisor.add("leaky", {"in_job": in_job})
        await hub.until_status("leaky", "running")

        async with asyncio.timeout(1):
            await hub.supervisor.set_enabled("leaky", False)
        await asyncio.sleep(0.05)

        assert await hub.status("leaky") == "stopped"
        assert hub.supervisor.running("leaky") is None


async def test_a_disable_cancelled_while_it_stops_leaves_the_connection_usable(
    tmp_path: Path,
) -> None:
    async with supervising(tmp_path, PLUGINS) as hub:
        await hub.supervisor.add("leaky", {"stop_seconds": 0.1})
        await hub.until_status("leaky", "running")

        with pytest.raises(TimeoutError):
            async with asyncio.timeout(0.02):
                await hub.supervisor.set_enabled("leaky", False)

        await hub.supervisor.set_enabled("leaky", True)
        await hub.until_status("leaky", "running")
        await hub.supervisor.remove("leaky")
        assert await hub.supervisor.list() == []


async def test_a_stopped_connection_can_start_again(tmp_path: Path) -> None:
    async with supervising(tmp_path, PLUGINS) as hub:
        await hello(hub)
        await hub.supervisor.set_enabled("home", False)

        await hub.supervisor.set_enabled("home", True)

        await hub.until_status("home", "running")
        await hub.call("home.desk", "hello.lamp.switch", {"on": True})


async def test_a_running_connection_is_not_started_again(tmp_path: Path) -> None:
    async with supervising(tmp_path, PLUGINS) as hub:
        await hello(hub)
        running = hub.running("home", Hello)

        await hub.supervisor.set_enabled("home", True)
        await asyncio.sleep(0.05)

        assert hub.running("home", Hello) is running
        assert await stored(hub, "home", "starts") == 1


async def test_the_hub_stops_its_connections_when_it_stops(tmp_path: Path) -> None:
    async with supervising(tmp_path, PLUGINS) as hub:
        await hello(hub)

    async with supervising(tmp_path, PLUGINS) as again:
        assert await stored(again, "home", "stops") == 1
    desk = hub.registry.state("home.desk")
    assert desk is not None and desk.status == "offline"


async def test_an_entity_of_a_type_its_plugin_does_not_list_is_refused(tmp_path: Path) -> None:
    async with supervising(tmp_path, PLUGINS) as hub:
        await hello(hub)

        with pytest.raises(PluginContractError, match=r"hello\.alien"):
            await hub.call("home", "hello.add_alien")
        assert hub.registry.record("home.alien") is None


async def test_a_removed_entity_is_forgotten(tmp_path: Path) -> None:
    async with supervising(tmp_path, PLUGINS) as hub:
        await hello(hub)

        await hub.call("home", "hello.forget", {"local_id": "desk"})

        assert hub.registry.state("home.desk") is None
        assert "desk" not in hub.running("home", Hello).entities
        with pytest.raises(NotFound):
            await hub.call("home.desk", "hello.lamp.switch", {"on": True})


def test_backoff_doubles_up_to_its_limit() -> None:
    backoff = Backoff(base=2, max=10)

    assert [backoff.delay(n) for n in (1, 2, 3, 4, 5000)] == [2, 4, 8, 10, 10]


async def test_a_plugin_that_runs_once_refuses_while_another_of_its_connections_runs(
    tmp_path: Path,
) -> None:
    async with supervising(tmp_path, PLUGINS, backoff=Backoff(base=60, max=60)) as hub:
        supervisor = hub.supervisor
        await hub.start("solo", "one", Solo)
        await supervisor.add("solo", {}, connection="two")
        await hub.until_status("two", "error")
        assert (await supervisor.get("two")).problem == "one runs"

        # It need not wait out its backoff.
        await supervisor.set_enabled("one", False)
        await hub.until_status("two", "running")
        await supervisor.set_enabled("one", True)
        await hub.until_status("one", "error")
        assert (await supervisor.get("one")).problem == "two runs"

        await supervisor.remove("two")
        await hub.until_status("one", "running")


async def test_a_run_once_connection_refuses_while_one_that_began_earlier_starts(
    tmp_path: Path,
) -> None:
    async with supervising(tmp_path, PLUGINS, backoff=Backoff(base=60, max=60)) as hub:
        supervisor = hub.supervisor
        await supervisor.add("solo", {}, connection="one", enabled=False)
        await supervisor.add("solo", {"hold": True}, connection="two")
        await checked("two")

        # Added first, but it began to start later.
        await supervisor.set_enabled("one", True)
        await hub.until_status("one", "error")
        assert (await supervisor.get("one")).problem == "two runs"
        Solo.gate.set()
        await hub.until_status("two", "running")


async def test_a_run_once_connection_added_while_another_starts_refuses(tmp_path: Path) -> None:
    async with supervising(tmp_path, PLUGINS, backoff=Backoff(base=60, max=60)) as hub:
        supervisor = hub.supervisor
        await supervisor.add("solo", {"hold": True}, connection="one")
        await checked("one")
        await supervisor.add("solo", {}, connection="two")
        await hub.until_status("two", "error")
        assert (await supervisor.get("two")).problem == "one runs"
        Solo.gate.set()
        await hub.until_status("one", "running")


async def test_of_run_once_connections_enabled_at_load_only_the_first_added_starts(
    tmp_path: Path,
) -> None:
    async with supervising(tmp_path, PLUGINS) as hub:
        await hub.supervisor.add("solo", {}, connection="one", enabled=False)
        await hub.supervisor.add("solo", {}, connection="two", enabled=False)
    database = await Database.open(tmp_path / "shelter.db")
    try:
        for connection in ("one", "two"):
            await ConnectionRows(database, lambda: 1.0).set_enabled(connection, True)
    finally:
        await database.close()

    async with supervising(tmp_path, PLUGINS, backoff=Backoff(base=60, max=60)) as hub:
        await hub.until_status("one", "running")
        await hub.until_status("two", "error")
        assert (await hub.supervisor.get("two")).problem == "one runs"
