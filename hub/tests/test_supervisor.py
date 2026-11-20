import asyncio
import time
from collections.abc import AsyncIterator, Awaitable, Callable
from pathlib import Path

import httpx
import pytest
from pydantic import Field, JsonValue, field_validator
from shelter.backoff import Backoff
from shelter.caller import Caller
from shelter.channels import Channels
from shelter.db import ConnectionKV, Database
from shelter.operations import Operations
from shelter.routes import PluginRoutes
from shelter.state import State
from shelter.supervisor import Supervisor
from shelter.video import VideoRegistry
from shelter.wire import EntityStatus
from shelter_core import (
    Connection,
    ConnectionUnavailable,
    EntityType,
    InvalidArguments,
    PermissionDenied,
    Plugin,
    PluginContractError,
    Ref,
    Scope,
    Secret,
    Settings,
    action,
    query,
)

OWNER = Caller("owner", "phone")
GUEST = Caller("guest", "visitor")


class Lamp(EntityType):
    on: bool


class Meter(EntityType):
    count: int


class Alien(EntityType):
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


class Hello(Connection[HelloSettings]):
    def __init__(self, scope: Scope, settings: HelloSettings) -> None:
        super().__init__(scope, settings)
        self.broken = False
        self.polls = 0

    async def start(self) -> None:
        starts = await self.count("starts")
        if starts <= self.settings.fail_starts:
            raise RuntimeError(f"start {starts} failed")
        if self.settings.hang:
            await asyncio.sleep(10)
        self.entities.add("desk", Lamp, "Desk", guests=True).set(Lamp(on=False))
        self.entities.add("hall", Lamp, "Hall").set(Lamp(on=False))
        self.entities.add("meter", Meter, "Meter").set(Meter(count=0))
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
        self.entities["meter"].update(count=self.polls)

    async def stop(self) -> None:
        await self.count("stops")

    async def health(self) -> str | None:
        if self.settings.problem == "raise":
            raise OSError("no answer")
        return self.settings.problem

    @action("Switch a lamp", guests=True)
    async def switch(self, lamp: Ref[Lamp], on: bool) -> None:
        self.entities[lamp.local_id].update(on=on)

    @action("Crash")
    async def crash(self) -> None:
        async def boom() -> None:
            raise RuntimeError("boom")

        self.spawn(boom())

    @action("Break polling")
    async def break_poll(self, broken: bool) -> None:
        self.broken = broken

    @action("Rotate the token")
    async def rotate(self, token: str) -> None:
        await self.save_settings(token=token)

    @action("Poll at another rate")
    async def set_poll(self, seconds: float) -> None:
        await self.save_settings(poll_seconds=seconds)

    @query("The token")
    async def token(self) -> str | None:
        return self.settings.token.get_secret_value() if self.settings.token else None

    @action("Add an entity of a type the plugin does not declare")
    async def add_alien(self) -> None:
        self.entities.add("alien", Alien, "Alien")

    @action("Remove a lamp")
    async def forget(self, lamp: Ref[Lamp]) -> None:
        self.entities.remove(lamp.local_id)

    @action("Set a lamp to a meter value")
    async def misuse(self, lamp: Ref[Lamp]) -> None:
        self.entities[lamp.local_id].set(Meter(count=1))


class PickySettings(Settings):
    mode: str = "on"

    @field_validator("mode")
    @classmethod
    def known(cls, mode: str) -> str:
        return {"on": "on"}[mode]


class Picky(Connection[PickySettings]):
    async def start(self) -> None:
        pass


HELLO = Plugin("hello", "Hello", Hello, types=[Lamp, Meter])
PICKY = Plugin("picky", "Picky", Picky)
SLOW = Plugin("slow", "Slow", Hello, types=[Lamp, Meter], start_timeout=0.05)

type Saved = list[tuple[str, dict[str, JsonValue]]]


@pytest.fixture
async def db(tmp_path: Path) -> AsyncIterator[Database]:
    db = await Database.open(tmp_path / "shelter.db")
    yield db
    await db.close()


@pytest.fixture
def state() -> State:
    return State(time.time)


@pytest.fixture
def ops() -> Operations:
    return Operations()


@pytest.fixture
def saved() -> Saved:
    return []


@pytest.fixture
def backoff() -> Backoff:
    return Backoff(base=0.01, max=0.01)


@pytest.fixture
async def supervisor(
    db: Database, state: State, ops: Operations, saved: Saved, backoff: Backoff, tmp_path: Path
) -> AsyncIterator[Supervisor]:
    async def save(connection: str, settings: dict[str, JsonValue]) -> None:
        saved.append((connection, settings))

    transport = httpx.MockTransport(lambda _: httpx.Response(500))
    async with httpx.AsyncClient(transport=transport) as http:
        supervisor = Supervisor(
            state=state,
            operations=ops,
            http=http,
            database=db,
            save_settings=save,
            channels=Channels(),
            video=VideoRegistry(ops),
            routes=PluginRoutes([]),
            files=tmp_path / "processes",
            backoff=backoff,
        )
        task = asyncio.create_task(supervisor.run())
        yield supervisor
        task.cancel()
        await asyncio.wait([task])


async def until(check: Callable[[], Awaitable[bool]]) -> None:
    # Polls: the supervisor has no change events to wait on.
    async with asyncio.timeout(2):
        while not await check():  # noqa: ASYNC110
            await asyncio.sleep(0.005)


async def until_status(supervisor: Supervisor, connection: str, status: str) -> None:
    async def reached() -> bool:
        return supervisor.status(connection).status == status

    await until(reached)


async def stored(db: Database, connection: str, key: str) -> JsonValue:
    return await ConnectionKV(db).store(connection).get(key)


def status_of(state: State, entity_id: str) -> EntityStatus | None:
    current = state.get(entity_id)
    return current.status if current else None


async def test_a_started_connection_publishes_its_entities_and_operations(
    supervisor: Supervisor, state: State, ops: Operations
) -> None:
    supervisor.start("home", HELLO, {}, {})
    await until_status(supervisor, "home", "running")

    await ops.run("hello.switch", {"lamp": "home.desk", "on": True}, OWNER)

    desk = state.get("home.desk")
    assert desk is not None and (desk.value, desk.status) == (Lamp(on=True), "live")
    assert (await supervisor.health("home")).level == "ok"


async def test_an_owner_override_decides_guest_visibility(
    supervisor: Supervisor, ops: Operations
) -> None:
    supervisor.start("home", HELLO, {}, {"desk": False, "hall": True})
    await until_status(supervisor, "home", "running")

    await ops.run("hello.switch", {"lamp": "home.hall", "on": True}, GUEST)
    with pytest.raises(PermissionDenied):
        await ops.run("hello.switch", {"lamp": "home.desk", "on": True}, GUEST)


async def test_a_failing_start_is_retried_until_it_succeeds(
    supervisor: Supervisor, db: Database
) -> None:
    supervisor.start("home", HELLO, {"fail_starts": 2}, {})
    await until_status(supervisor, "home", "running")

    assert await stored(db, "home", "starts") == 3
    # `stop` runs after a failed start too, to release what it took.
    assert await stored(db, "home", "stops") == 2


async def test_a_start_that_takes_too_long_fails(supervisor: Supervisor) -> None:
    supervisor.start("slow", SLOW, {"hang": True}, {})
    await until_status(supervisor, "slow", "error")

    health = await supervisor.health("slow")
    assert health.level == "error"
    assert health.problem is not None and "timed out" in health.problem


@pytest.mark.parametrize("backoff", [Backoff(base=0.3, max=0.3)])
async def test_a_crash_takes_the_connection_down_until_it_restarts(
    supervisor: Supervisor, state: State, ops: Operations, db: Database
) -> None:
    supervisor.start("home", HELLO, {}, {})
    await until_status(supervisor, "home", "running")

    await ops.run("hello.crash", {}, OWNER)
    await until_status(supervisor, "home", "error")

    assert supervisor.status("home").problem == "crashed: boom"
    assert status_of(state, "home.desk") == "offline"
    assert await stored(db, "home", "stops") == 1
    with pytest.raises(ConnectionUnavailable):
        await ops.run("hello.switch", {"lamp": "home.desk", "on": True}, OWNER)

    await until_status(supervisor, "home", "running")
    assert status_of(state, "home.desk") == "live"
    assert await stored(db, "home", "starts") == 2


@pytest.mark.parametrize("backoff", [Backoff(base=0.02, max=1)])
async def test_a_connection_that_keeps_crashing_backs_off(
    supervisor: Supervisor, db: Database
) -> None:
    supervisor.start("home", HELLO, {"crash_soon": True}, {})
    await asyncio.sleep(0.4)

    # Gaps of 0.02, 0.04, 0.08, 0.16 s: five starts at most. Without backoff, about 20.
    starts = await stored(db, "home", "starts")
    assert isinstance(starts, int) and 3 <= starts <= 5


async def test_a_crash_leaves_other_connections_running(
    supervisor: Supervisor, state: State, ops: Operations, db: Database
) -> None:
    supervisor.start("home", HELLO, {}, {})
    supervisor.start("cabin", HELLO, {}, {})
    await until_status(supervisor, "home", "running")
    await until_status(supervisor, "cabin", "running")

    await ops.run("hello.crash", {"connection": "home"}, OWNER)

    async def restarted() -> bool:
        return await stored(db, "home", "starts") == 2

    await until(restarted)
    assert await stored(db, "cabin", "starts") == 1
    assert supervisor.status("cabin").status == "running"
    await ops.run("hello.switch", {"lamp": "cabin.desk", "on": True}, OWNER)


async def test_saved_settings_reach_the_connection_and_outlive_a_restart(
    supervisor: Supervisor, ops: Operations, db: Database, saved: Saved
) -> None:
    supervisor.start("home", HELLO, {"token": "old"}, {})
    await until_status(supervisor, "home", "running")

    await ops.run("hello.rotate", {"token": "new"}, OWNER)

    assert await ops.run("hello.token", {}, OWNER) == "new"
    assert saved == [("home", HelloSettings.model_validate({"token": "new"}).stored())]
    await ops.run("hello.crash", {}, OWNER)

    async def restarted() -> bool:
        return await stored(db, "home", "starts") == 2

    await until(restarted)
    await until_status(supervisor, "home", "running")
    assert await ops.run("hello.token", {}, OWNER) == "new"


async def test_invalid_saved_settings_are_refused(
    supervisor: Supervisor, ops: Operations, saved: Saved
) -> None:
    supervisor.start("home", HELLO, {}, {})
    await until_status(supervisor, "home", "running")

    with pytest.raises(PluginContractError, match="poll_seconds"):
        await ops.run("hello.set_poll", {"seconds": -1}, OWNER)
    assert saved == []


async def test_invalid_settings_are_an_error_without_a_retry(
    supervisor: Supervisor, db: Database
) -> None:
    supervisor.start("home", HELLO, {"fail_starts": "many"}, {})
    await until_status(supervisor, "home", "error")
    await asyncio.sleep(0.05)

    problem = supervisor.status("home").problem
    assert problem is not None and "fail_starts" in problem
    assert await stored(db, "home", "starts") is None


async def test_a_settings_validator_that_raises_does_not_stop_the_others(
    supervisor: Supervisor,
) -> None:
    supervisor.start("picky", PICKY, {"mode": "off"}, {})
    supervisor.start("home", HELLO, {}, {})
    await until_status(supervisor, "picky", "error")
    await until_status(supervisor, "home", "running")

    assert supervisor.status("picky").problem == "invalid settings: 'off'"


async def test_a_failing_job_degrades_health_until_it_passes(
    supervisor: Supervisor, ops: Operations
) -> None:
    supervisor.start("home", HELLO, {}, {})
    await until_status(supervisor, "home", "running")

    await ops.run("hello.break_poll", {"broken": True}, OWNER)

    async def level_is(level: str) -> bool:
        return (await supervisor.health("home")).level == level

    await until(lambda: level_is("degraded"))
    assert (await supervisor.health("home")).problem == "poll: sensor gone"
    assert supervisor.status("home").status == "running"
    await ops.run("hello.break_poll", {"broken": False}, OWNER)
    await until(lambda: level_is("ok"))


@pytest.mark.parametrize(("now", "polls"), [(True, 1), (False, 0)])
async def test_a_job_runs_at_once_unless_it_waits_for_its_interval(
    supervisor: Supervisor, state: State, now: bool, polls: int
) -> None:
    supervisor.start("home", HELLO, {"poll_seconds": 60, "poll_now": now}, {})
    await until_status(supervisor, "home", "running")
    await asyncio.sleep(0.05)

    meter = state.get("home.meter")
    assert meter is not None
    assert meter.value == Meter(count=polls)


async def test_the_plugin_reports_its_own_problem(supervisor: Supervisor) -> None:
    supervisor.start("home", HELLO, {"problem": "no account"}, {})
    await until_status(supervisor, "home", "running")

    health = await supervisor.health("home")
    assert (health.level, health.problem) == ("degraded", "no account")


async def test_a_failing_health_check_is_an_error(supervisor: Supervisor) -> None:
    supervisor.start("home", HELLO, {"problem": "raise"}, {})
    await until_status(supervisor, "home", "running")

    health = await supervisor.health("home")
    assert (health.level, health.problem) == ("error", "health check failed: no answer")


async def test_stop_ends_background_work_and_takes_the_connection_down(
    supervisor: Supervisor, state: State, ops: Operations, db: Database
) -> None:
    supervisor.start("home", HELLO, {}, {})
    await until_status(supervisor, "home", "running")

    await supervisor.stop("home")

    meter = state.get("home.meter")
    await asyncio.sleep(0.05)
    assert state.get("home.meter") == meter
    assert meter is not None and meter.status == "offline"
    assert await stored(db, "home", "stops") == 1
    with pytest.raises(ConnectionUnavailable):
        await ops.run("hello.switch", {"lamp": "home.desk", "on": True}, OWNER)


async def test_a_stopped_connection_can_start_again(
    supervisor: Supervisor, ops: Operations
) -> None:
    supervisor.start("home", HELLO, {}, {})
    await until_status(supervisor, "home", "running")
    await supervisor.stop("home")

    supervisor.start("home", HELLO, {}, {})
    await until_status(supervisor, "home", "running")
    await ops.run("hello.switch", {"lamp": "home.desk", "on": True}, OWNER)


async def test_connections_started_before_run_start_with_it(
    db: Database, state: State, ops: Operations, tmp_path: Path
) -> None:
    async def save(connection: str, settings: dict[str, JsonValue]) -> None: ...

    async with httpx.AsyncClient() as http:
        supervisor = Supervisor(
            state=state,
            operations=ops,
            http=http,
            database=db,
            save_settings=save,
            channels=Channels(),
            video=VideoRegistry(ops),
            routes=PluginRoutes([]),
            files=tmp_path / "processes",
        )
        supervisor.start("home", HELLO, {}, {})
        task = asyncio.create_task(supervisor.run())
        await until_status(supervisor, "home", "running")

        task.cancel()
        await asyncio.wait([task])

    assert await stored(db, "home", "stops") == 1
    assert status_of(state, "home.desk") == "offline"


async def test_an_entity_of_an_undeclared_type_is_refused(
    supervisor: Supervisor, ops: Operations
) -> None:
    supervisor.start("home", HELLO, {}, {})
    await until_status(supervisor, "home", "running")

    with pytest.raises(PluginContractError, match="alien"):
        await ops.run("hello.add_alien", {}, OWNER)


async def test_a_value_of_another_type_is_refused(supervisor: Supervisor, ops: Operations) -> None:
    supervisor.start("home", HELLO, {}, {})
    await until_status(supervisor, "home", "running")

    with pytest.raises(PluginContractError, match="meter"):
        await ops.run("hello.misuse", {"lamp": "home.desk"}, OWNER)


async def test_a_removed_entity_is_forgotten(
    supervisor: Supervisor, state: State, ops: Operations
) -> None:
    supervisor.start("home", HELLO, {}, {})
    await until_status(supervisor, "home", "running")

    await ops.run("hello.forget", {"lamp": "home.desk"}, OWNER)

    assert state.get("home.desk") is None
    with pytest.raises(InvalidArguments):
        await ops.run("hello.switch", {"lamp": "home.desk", "on": True}, OWNER)


def test_backoff_doubles_up_to_its_limit() -> None:
    backoff = Backoff(base=2, max=10)

    assert [backoff.delay(n) for n in (1, 2, 3, 4, 5000)] == [2, 4, 8, 10, 10]
