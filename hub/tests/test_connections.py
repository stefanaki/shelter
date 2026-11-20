import asyncio
import time
from collections.abc import AsyncIterator, Awaitable, Callable
from pathlib import Path

import httpx
import pytest
from pydantic import JsonValue
from shelter.backoff import Backoff
from shelter.caller import Caller
from shelter.channels import Channels
from shelter.connections import Connections
from shelter.db import (
    ConnectionKV,
    ConnectionRows,
    Database,
    LastStates,
    StoredConnection,
    StoredState,
)
from shelter.operations import Operations
from shelter.routes import PluginRoutes
from shelter.state import State
from shelter.supervisor import Supervisor
from shelter.video import VideoRegistry
from shelter_core import (
    Connection,
    ConnectionUnavailable,
    EntityType,
    InvalidArguments,
    NotFound,
    Plugin,
    Ref,
    Secret,
    Settings,
    action,
    query,
)

OWNER = Caller("owner", "phone")


class Lamp(EntityType):
    on: bool


class HelloSettings(Settings):
    greeting: str = "hello"
    token: Secret[str] | None = None


class Hello(Connection[HelloSettings]):
    # Set by a test: `rotate_later` sets `held`, then waits for `hold`.
    hold: asyncio.Event | None = None
    held: asyncio.Event | None = None

    async def start(self) -> None:
        self.entities.add("desk", Lamp, "Desk").set(Lamp(on=False))
        await self.store.set("started", True)

    @action("Switch a lamp")
    async def switch(self, lamp: Ref[Lamp], on: bool) -> None:
        self.entities[lamp.local_id].update(on=on)

    @query("The greeting")
    async def greeting(self) -> str:
        return self.settings.greeting

    @query("The token")
    async def token(self) -> str | None:
        return self.settings.token.get_secret_value() if self.settings.token else None

    @action("Rotate the token")
    async def rotate(self, token: str) -> None:
        await self.save_settings(token=token)

    @action("Rotate the token once the test lets it")
    async def rotate_later(self, token: str) -> None:
        if self.held is not None and self.hold is not None:
            self.held.set()
            await self.hold.wait()
        await self.save_settings(token=token)


class SoloSettings(Settings):
    greeting: str


class Solo(Connection[SoloSettings]):
    async def start(self) -> None:
        pass

    @query("The greeting")
    async def greeting(self) -> str:
        return self.settings.greeting

    @action("Save a greeting")
    async def keep(self, greeting: str) -> None:
        await self.save_settings(greeting=greeting)


HELLO = Plugin("hello", "Hello", Hello, types=[Lamp])
SOLO = Plugin("solo", "Solo", Solo, single=True)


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
def rows(db: Database) -> ConnectionRows:
    return ConnectionRows(db, time.time)


type Make = Callable[[dict[str, dict[str, JsonValue]]], Awaitable[Connections]]


class Gate:
    """Holds a connection's settings save before it reaches the database while closed."""

    def __init__(self, rows: ConnectionRows) -> None:
        self.rows = rows
        self.open = asyncio.Event()
        self.open.set()
        self.waiting = asyncio.Event()

    async def save_settings(self, connection: str, settings: dict[str, JsonValue]) -> None:
        self.waiting.set()
        await self.open.wait()
        await self.rows.save_settings(connection, settings)


@pytest.fixture
def gate(rows: ConnectionRows) -> Gate:
    return Gate(rows)


@pytest.fixture
async def make(
    db: Database,
    state: State,
    ops: Operations,
    rows: ConnectionRows,
    gate: Gate,
    tmp_path: Path,
) -> AsyncIterator[Make]:
    """Connections over a running supervisor, loaded with `config` as config.toml's tables.
    Calling it again restarts the hub on the same database."""
    running: list[asyncio.Task[None]] = []
    transport = httpx.MockTransport(lambda _: httpx.Response(500))
    async with httpx.AsyncClient(transport=transport) as http, asyncio.TaskGroup() as group:

        async def make(config: dict[str, dict[str, JsonValue]]) -> Connections:
            for task in running:
                task.cancel()
            if running:
                await asyncio.wait(running)
            supervisor = Supervisor(
                state=state,
                operations=ops,
                http=http,
                database=db,
                save_settings=gate.save_settings,
                channels=Channels(),
                video=VideoRegistry(ops),
                routes=PluginRoutes([]),
                files=tmp_path / "processes",
                backoff=Backoff(base=0.01, max=0.01),
            )
            connections = Connections(
                plugins=[HELLO, SOLO],
                rows=rows,
                supervisor=supervisor,
                operations=ops,
                state=state,
                config=config,
            )
            await connections.load()
            running.append(group.create_task(supervisor.run()))
            return connections

        yield make
        for task in running:
            task.cancel()


@pytest.fixture
async def connections(make: Make) -> Connections:
    return await make({"solo": {"greeting": "hi"}})


async def until_status(connections: Connections, connection: str, status: str) -> None:
    # Polls: the supervisor has no change events to wait on.
    async with asyncio.timeout(2):
        while (await connections.get(connection)).status != status:  # noqa: ASYNC110
            await asyncio.sleep(0.005)


async def test_load_starts_enabled_rows_and_single_plugins(
    make: Make, rows: ConnectionRows, ops: Operations
) -> None:
    connections = await make({"solo": {"greeting": "hi"}})
    await connections.add("hello", {}, connection="home")
    await connections.add("hello", {}, connection="cabin", enabled=False)

    again = await make({"solo": {"greeting": "hi"}})

    await until_status(again, "home", "running")
    await until_status(again, "solo", "running")
    statuses = {c.id: (c.status, c.single) for c in await again.list()}
    assert statuses == {
        "home": ("running", False),
        "cabin": ("stopped", False),
        "solo": ("running", True),
    }
    assert await ops.run("solo.greeting", {}, OWNER) == "hi"


async def test_a_single_plugin_with_invalid_config_is_in_error(make: Make) -> None:
    connections = await make({})

    await until_status(connections, "solo", "error")
    assert "greeting" in str((await connections.get("solo")).problem)


async def test_add_stores_and_starts_a_connection(
    connections: Connections, rows: ConnectionRows, ops: Operations
) -> None:
    added = await connections.add("hello", {"greeting": "hey", "token": "t"})

    assert added == "hello"
    await until_status(connections, "hello", "running")
    stored = await rows.get("hello")
    assert stored is not None and stored.settings == {"greeting": "hey", "token": "t"}
    await ops.run("hello.switch", {"lamp": "hello.desk", "on": True}, OWNER)


async def test_add_suggests_the_next_free_id(connections: Connections) -> None:
    assert await connections.add("hello", {}, enabled=False) == "hello"
    assert await connections.add("hello", {}, enabled=False) == "hello_2"


@pytest.mark.parametrize(
    ("connection", "problem"),
    [
        ("Home", "lowercase"),
        ("2home", "lowercase"),
        ("solo", "taken"),
        ("hub", "hub"),
        ("tv", "hub"),
        ("h" * 65, "up to 64"),
    ],
)
async def test_add_refuses_an_id_it_cannot_take(
    connections: Connections, connection: str, problem: str
) -> None:
    with pytest.raises(InvalidArguments, match=problem):
        await connections.add("hello", {}, connection=connection)


async def test_add_refuses_a_taken_id(connections: Connections) -> None:
    await connections.add("hello", {}, connection="home", enabled=False)

    with pytest.raises(InvalidArguments, match="taken"):
        await connections.add("hello", {}, connection="home")


@pytest.mark.parametrize(("plugin", "problem"), [("nowhere", "installed"), ("solo", "built")])
async def test_add_refuses_a_plugin_it_cannot_add(
    connections: Connections, plugin: str, problem: str
) -> None:
    with pytest.raises(InvalidArguments, match=problem):
        await connections.add(plugin, {})


async def test_add_refuses_invalid_settings(connections: Connections, rows: ConnectionRows) -> None:
    with pytest.raises(InvalidArguments, match="greeting"):
        await connections.add("hello", {"greeting": 3})

    assert await rows.load() == {}


async def test_a_settings_change_restarts_the_connection_with_them(
    connections: Connections, ops: Operations
) -> None:
    await connections.add("hello", {"greeting": "hey", "token": "t"}, connection="home")
    await until_status(connections, "home", "running")

    # A form leaves the secret out: it is kept.
    await connections.change("home", {"greeting": "yo"})

    await until_status(connections, "home", "running")
    assert await ops.run("hello.greeting", {}, OWNER) == "yo"
    assert await ops.run("hello.token", {}, OWNER) == "t"


async def test_a_settings_change_can_drop_a_stale_field(
    connections: Connections, rows: ConnectionRows
) -> None:
    await connections.add("hello", {}, connection="home")
    await rows.save_settings("home", {"greeting": "hey", "colour": "red"})

    await connections.change("home", {"greeting": "yo"})

    stored = await rows.get("home")
    assert stored is not None and stored.settings == {"greeting": "yo", "token": None}


async def test_a_settings_change_keeps_a_secret_the_connection_saved(
    connections: Connections, ops: Operations
) -> None:
    await connections.add("hello", {"token": "old"}, connection="home")
    await until_status(connections, "home", "running")
    await ops.run("hello.rotate", {"token": "new"}, OWNER)

    await connections.change("home", {"greeting": "yo"})

    await until_status(connections, "home", "running")
    assert await ops.run("hello.token", {}, OWNER) == "new"


async def test_invalid_settings_leave_the_connection_running(
    connections: Connections, ops: Operations
) -> None:
    await connections.add("hello", {"greeting": "hey"}, connection="home")
    await until_status(connections, "home", "running")

    with pytest.raises(InvalidArguments, match="greeting"):
        await connections.change("home", {"greeting": 3})

    assert (await connections.get("home")).status == "running"
    assert await ops.run("hello.greeting", {}, OWNER) == "hey"


async def test_disable_stops_a_connection_and_enable_starts_it(
    connections: Connections, ops: Operations, state: State
) -> None:
    await connections.add("hello", {}, connection="home")
    await until_status(connections, "home", "running")

    await connections.set_enabled("home", False)

    assert (await connections.get("home")).status == "stopped"
    desk = state.get("home.desk")
    assert desk is not None and desk.status == "offline"
    with pytest.raises(ConnectionUnavailable):
        await ops.run("hello.switch", {"lamp": "home.desk", "on": True}, OWNER)

    await connections.set_enabled("home", True)

    await until_status(connections, "home", "running")
    await ops.run("hello.switch", {"lamp": "home.desk", "on": True}, OWNER)


async def test_remove_forgets_a_connection_and_its_rows(
    connections: Connections, db: Database, rows: ConnectionRows, ops: Operations, state: State
) -> None:
    await connections.add("hello", {}, connection="home")
    await until_status(connections, "home", "running")
    await LastStates(db).save([StoredState("home.desk", "hello.lamp", {"on": True}, 1.0)])

    await connections.remove("home")

    assert await rows.get("home") is None
    assert await ConnectionKV(db).store("home").get("started") is None
    assert await LastStates(db).load() == []
    assert state.get("home.desk") is None
    with pytest.raises(InvalidArguments):
        await ops.run("hello.switch", {"lamp": "home.desk", "on": True}, OWNER)
    with pytest.raises(NotFound):
        await connections.get("home")


type Edit = Callable[[Connections], Awaitable[None]]

EDITS: dict[str, Edit] = {
    "change": lambda c: c.change("solo", {"greeting": "yo"}),
    "set_enabled": lambda c: c.set_enabled("solo", False),
    "remove": lambda c: c.remove("solo"),
}


@pytest.mark.parametrize("edit", EDITS.values(), ids=EDITS.keys())
async def test_a_single_plugin_is_not_editable(connections: Connections, edit: Edit) -> None:
    with pytest.raises(InvalidArguments, match=r"config\.toml"):
        await edit(connections)


async def test_a_single_plugin_cannot_save_its_settings(
    connections: Connections, ops: Operations
) -> None:
    await until_status(connections, "solo", "running")

    with pytest.raises(NotFound, match="solo"):
        await ops.run("solo.keep", {"greeting": "yo"}, OWNER)


async def test_a_connection_of_a_plugin_no_longer_installed_is_in_error(
    make: Make, rows: ConnectionRows
) -> None:
    await rows.add(StoredConnection("gone", "vanished", True, {}, {}))

    connections = await make({"solo": {"greeting": "hi"}})

    info = await connections.get("gone")
    assert (info.status, info.problem) == ("error", "plugin vanished is not installed")


async def test_unknown_connections_are_not_found(connections: Connections) -> None:
    with pytest.raises(NotFound):
        await connections.change("nowhere", {})
    with pytest.raises(NotFound):
        await connections.set_enabled("nowhere", True)
    with pytest.raises(NotFound):
        await connections.remove("nowhere")


async def test_a_save_under_way_finishes_before_a_settings_change(
    connections: Connections, ops: Operations, gate: Gate, rows: ConnectionRows
) -> None:
    await connections.add("hello", {"greeting": "hey", "token": "old"}, connection="home")
    await until_status(connections, "home", "running")
    gate.open.clear()
    async with asyncio.TaskGroup() as group:
        group.create_task(ops.run("hello.rotate", {"token": "new"}, OWNER))
        await gate.waiting.wait()
        group.create_task(connections.change("home", {"greeting": "yo"}))
        await until_status(connections, "home", "stopped")
        # Without waiting for the save, the change would be stored by now and the save after it.
        await asyncio.sleep(0.02)
        gate.open.set()

    stored = await rows.get("home")
    assert stored is not None and stored.settings == {"greeting": "yo", "token": "new"}


async def test_a_stopped_connection_cannot_save_its_settings(
    connections: Connections, ops: Operations, rows: ConnectionRows, monkeypatch: pytest.MonkeyPatch
) -> None:
    hold, held = asyncio.Event(), asyncio.Event()
    monkeypatch.setattr(Hello, "hold", hold)
    monkeypatch.setattr(Hello, "held", held)
    await connections.add("hello", {"token": "old"}, connection="home")
    await until_status(connections, "home", "running")

    with pytest.raises(ExceptionGroup) as raised:
        async with asyncio.TaskGroup() as group:
            group.create_task(ops.run("hello.rotate_later", {"token": "new"}, OWNER))
            await held.wait()
            await connections.set_enabled("home", False)
            hold.set()

    assert raised.group_contains(ConnectionUnavailable, match="home")
    stored = await rows.get("home")
    assert stored is not None and stored.settings["token"] == "old"


async def test_a_row_being_started_lists_as_stopped(
    connections: Connections, rows: ConnectionRows
) -> None:
    # As between a change storing its row and starting the connection again.
    await rows.add(StoredConnection("home", "hello", True, {}, {}))

    assert (await connections.get("home")).status == "stopped"


async def test_operations_of_a_plugin_with_no_running_connection_are_known(
    connections: Connections, ops: Operations
) -> None:
    assert ops.spec("hello.switch").id == "hello.switch"
    with pytest.raises(ConnectionUnavailable):
        await ops.run("hello.greeting", {}, OWNER)


async def test_rows_that_clash_with_a_single_plugin_are_ignored(
    make: Make, rows: ConnectionRows
) -> None:
    await rows.add(StoredConnection("solo", "hello", True, {}, {}))
    await rows.add(StoredConnection("extra", "solo", True, {"greeting": "x"}, {}))

    connections = await make({"solo": {"greeting": "hi"}})

    await until_status(connections, "solo", "running")
    listed = {c.id: (c.status, c.problem) for c in await connections.list()}
    assert listed == {"extra": ("error", "plugin solo is built in"), "solo": ("running", None)}


async def test_a_single_plugin_keeps_its_entities_visibility(connections: Connections) -> None:
    await until_status(connections, "solo", "running")

    with pytest.raises(InvalidArguments, match="built into the hub"):
        await connections.set_guests("solo.anything", True)


async def test_a_guest_override_is_stored_with_the_row(
    connections: Connections, rows: ConnectionRows
) -> None:
    await connections.add("hello", {})
    await until_status(connections, "hello", "running")

    await connections.set_guests("hello.desk", True)

    stored = await rows.get("hello")
    assert stored is not None
    assert stored.guests == {"desk": True}


async def test_an_override_of_an_entity_no_longer_shown_can_be_cleared(
    connections: Connections, rows: ConnectionRows
) -> None:
    await rows.add(StoredConnection("old", "hello", False, {}, {"gone": True}))

    with pytest.raises(NotFound):
        await connections.set_guests("old.gone", True)
    await connections.set_guests("old.gone", None)

    stored = await rows.get("old")
    assert stored is not None and stored.guests == {}
