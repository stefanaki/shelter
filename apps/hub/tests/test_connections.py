"""Stored connections (§5.1): the owner adds, changes, disables and removes them, and each
change reaches the running hub at once."""

import asyncio
import sqlite3
from contextlib import closing
from pathlib import Path

import pytest
from pydantic import Field
from shelter.db import ConnectionRows, Database, LastStates, StoredConnection, StoredState
from shelter_core import (
    Connection,
    ConnectionUnavailable,
    Entity,
    InvalidArguments,
    NotFound,
    Plugin,
    Secret,
    Settings,
    State,
    action,
    query,
)
from supervision import Kernel, supervising


class LampState(State):
    on: bool


class Lamp(Entity[LampState], package="hello"):
    def __init__(self, local_id: str) -> None:
        super().__init__(local_id, name=local_id.title())

    @action("Switch a lamp")
    async def switch(self, on: bool) -> None:
        self.state = LampState(on=on)


class HelloSettings(Settings):
    greeting: str = "hello"
    token: Secret[str] | None = None
    lamps: list[str] = Field(default_factory=lambda: ["desk"])


class Hello(Connection[HelloSettings]):
    # Set by a test: `rotate_later` sets `held`, then waits for `hold`.
    hold: asyncio.Event | None = None
    held: asyncio.Event | None = None

    async def start(self) -> None:
        for lamp in self.settings.lamps:
            self.add(Lamp(lamp))
        await self.store.set("started", True)

    @query("The greeting")
    async def greeting(self) -> str:
        return self.settings.greeting

    @query("The token")
    async def token(self) -> str | None:
        return self.settings.token.get_secret_value() if self.settings.token else None

    @action("Rotate the token")
    async def rotate(self, token: str) -> None:
        if self.held is not None:
            self.held.set()
        await self.save_settings(token=token)

    @action("Rotate the token once the test lets it")
    async def rotate_later(self, token: str) -> None:
        if self.held is not None and self.hold is not None:
            self.held.set()
            await self.hold.wait()
        await self.save_settings(token=token)

    @action("Forget the token", confirm=True)
    async def forget_token(self) -> None:
        await self.save_settings(token=None)


HELLO = Plugin("hello", "Hello", Hello, types=[Lamp])


async def store_rows(tmp_path: Path, *rows: StoredConnection) -> None:
    database = await Database.open(tmp_path / "shelter.db")
    for row in rows:
        await ConnectionRows(database, lambda: 1.0).add(row)
    await database.close()


async def test_the_load_starts_enabled_rows_and_leaves_disabled_ones(tmp_path: Path) -> None:
    async with supervising(tmp_path, [HELLO]) as kernel:
        await kernel.supervisor.add("hello", {}, connection="home")
        await kernel.supervisor.add("hello", {}, connection="cabin", enabled=False)

    async with supervising(tmp_path, [HELLO]) as again:
        await again.until_status("home", "running")
        statuses = {c.id: (c.status, c.enabled) for c in await again.supervisor.list()}
        assert statuses == {"home": ("running", True), "cabin": ("stopped", False)}
        assert await again.call("home", "hello.greeting") == "hello"


async def test_add_stores_and_starts_a_connection(tmp_path: Path) -> None:
    async with supervising(tmp_path, [HELLO]) as kernel:
        added = await kernel.supervisor.add("hello", {"greeting": "hey", "token": "t"})

        assert added == "hello"
        await kernel.until_status("hello", "running")
        stored = await kernel.rows.get("hello")
        assert stored is not None
        assert stored.settings == {"greeting": "hey", "token": "t", "lamps": ["desk"]}
        await kernel.call("hello.desk", "hello.lamp.switch", {"on": True})


async def test_add_suggests_the_next_free_id(tmp_path: Path) -> None:
    async with supervising(tmp_path, [HELLO]) as kernel:
        assert await kernel.supervisor.add("hello", {}, enabled=False) == "hello"
        assert await kernel.supervisor.add("hello", {}, enabled=False) == "hello_2"


@pytest.mark.parametrize(
    ("connection", "problem"),
    [
        ("Home", "lowercase"),
        ("2home", "lowercase"),
        ("pairing", "the hub"),
        ("connections", "the hub"),
        ("h" * 65, "up to 64"),
    ],
)
async def test_add_refuses_an_id_it_cannot_take(
    tmp_path: Path, connection: str, problem: str
) -> None:
    async with supervising(tmp_path, [HELLO]) as kernel:
        with pytest.raises(InvalidArguments, match=problem):
            await kernel.supervisor.add("hello", {}, connection=connection)


async def test_add_refuses_a_taken_id(tmp_path: Path) -> None:
    async with supervising(tmp_path, [HELLO]) as kernel:
        await kernel.supervisor.add("hello", {}, connection="home", enabled=False)

        with pytest.raises(InvalidArguments, match="taken"):
            await kernel.supervisor.add("hello", {}, connection="home")


async def test_add_refuses_a_plugin_that_is_not_installed(tmp_path: Path) -> None:
    async with supervising(tmp_path, [HELLO]) as kernel:
        with pytest.raises(InvalidArguments, match="installed"):
            await kernel.supervisor.add("nowhere", {})


async def test_add_refuses_invalid_settings(tmp_path: Path) -> None:
    async with supervising(tmp_path, [HELLO]) as kernel:
        with pytest.raises(InvalidArguments, match="greeting"):
            await kernel.supervisor.add("hello", {"greeting": 3})

        assert await kernel.rows.load() == {}


async def test_a_settings_change_restarts_the_connection_with_them(tmp_path: Path) -> None:
    async with supervising(tmp_path, [HELLO]) as kernel:
        await kernel.supervisor.add("hello", {"greeting": "hey", "token": "t"}, connection="home")
        await kernel.until_status("home", "running")

        # A form leaves the secret out: it is kept.
        await kernel.supervisor.change("home", {"greeting": "yo"})

        await kernel.until_status("home", "running")
        assert await kernel.call("home", "hello.greeting") == "yo"
        assert await kernel.call("home", "hello.token") == "t"


async def test_a_settings_change_can_drop_a_stale_field(tmp_path: Path) -> None:
    async with supervising(tmp_path, [HELLO]) as kernel:
        await kernel.supervisor.add("hello", {}, connection="home")
        await kernel.rows.save_settings("home", {"greeting": "hey", "colour": "red"})

        await kernel.supervisor.change("home", {"greeting": "yo"})

        stored = await kernel.rows.get("home")
        assert stored is not None
        assert stored.settings == {"greeting": "yo", "token": None, "lamps": ["desk"]}


async def test_a_settings_change_keeps_a_secret_the_connection_saved(tmp_path: Path) -> None:
    async with supervising(tmp_path, [HELLO]) as kernel:
        await kernel.supervisor.add("hello", {"token": "old"}, connection="home")
        await kernel.until_status("home", "running")
        await kernel.call("home", "hello.rotate", {"token": "new"})

        await kernel.supervisor.change("home", {"greeting": "yo"})

        await kernel.until_status("home", "running")
        assert await kernel.call("home", "hello.token") == "new"


async def test_invalid_settings_leave_the_connection_running(tmp_path: Path) -> None:
    async with supervising(tmp_path, [HELLO]) as kernel:
        await kernel.supervisor.add("hello", {"greeting": "hey"}, connection="home")
        await kernel.until_status("home", "running")

        with pytest.raises(InvalidArguments, match="greeting"):
            await kernel.supervisor.change("home", {"greeting": 3})

        assert await kernel.status("home") == "running"
        assert await kernel.call("home", "hello.greeting") == "hey"


async def test_entities_a_restart_does_not_add_again_leave(tmp_path: Path) -> None:
    async with supervising(tmp_path, [HELLO]) as kernel:
        await kernel.supervisor.add("hello", {"lamps": ["desk", "hall"]}, connection="home")
        await kernel.until_status("home", "running")

        await kernel.supervisor.change("home", {"lamps": ["desk"]})
        await kernel.until_status("home", "running")

        assert [e.id for e in kernel.registry.entities()] == ["home.desk"]
        assert kernel.registry.state("home.hall") is None


async def test_disable_hides_a_connection_s_entities_and_enable_brings_them_back(
    tmp_path: Path,
) -> None:
    async with supervising(tmp_path, [HELLO]) as kernel:
        await kernel.supervisor.add("hello", {}, connection="home")
        await kernel.until_status("home", "running")
        await kernel.call("home.desk", "hello.lamp.switch", {"on": True})

        await kernel.supervisor.set_enabled("home", False)

        assert await kernel.status("home") == "stopped"
        assert kernel.registry.entities() == []
        desk = kernel.registry.state("home.desk")
        assert desk is not None and (desk.value, desk.status) == (LampState(on=True), "offline")
        with pytest.raises(ConnectionUnavailable):
            await kernel.call("home.desk", "hello.lamp.switch", {"on": True})

        await kernel.supervisor.set_enabled("home", True)

        await kernel.until_status("home", "running")
        assert [e.id for e in kernel.registry.entities()] == ["home.desk"]
        await kernel.call("home.desk", "hello.lamp.switch", {"on": False})


async def test_a_disabled_connection_s_entities_wait_hidden_until_it_is_enabled(
    tmp_path: Path,
) -> None:
    async with supervising(tmp_path, [HELLO]) as kernel:
        await kernel.supervisor.add("hello", {}, connection="home")
        await kernel.until_status("home", "running")
        await kernel.call("home.desk", "hello.lamp.switch", {"on": True})
        await kernel.supervisor.set_guests("home.desk", True)
        await kernel.supervisor.set_enabled("home", False)

    async with supervising(tmp_path, [HELLO]) as again:
        assert again.registry.entities() == []
        desk = again.registry.state("home.desk")
        assert desk is not None and desk.value == LampState(on=True)

        await again.supervisor.set_enabled("home", True)

        # Before its start has run: the hub lists them from what it kept.
        listed = again.registry.entities()
        assert [(e.id, e.guests) for e in listed] == [("home.desk", True)]
        desk = again.registry.state("home.desk")
        assert desk is not None and (desk.value, desk.status) == (LampState(on=True), "restored")


async def test_a_restarted_hub_restores_the_last_states(tmp_path: Path) -> None:
    async with supervising(tmp_path, [HELLO]) as kernel:
        await kernel.supervisor.add("hello", {}, connection="home")
        await kernel.until_status("home", "running")
        await kernel.call("home.desk", "hello.lamp.switch", {"on": True})

    async with supervising(tmp_path, [HELLO]) as again:
        await again.until_status("home", "running")

        desk = again.registry.state("home.desk")
        # The lamp sets no state of its own when it starts: it starts from the saved one.
        assert desk is not None and (desk.value, desk.status) == (LampState(on=True), "restored")


async def test_remove_forgets_a_connection_and_its_rows(tmp_path: Path) -> None:
    async with supervising(tmp_path, [HELLO]) as kernel:
        await kernel.supervisor.add("hello", {}, connection="home")
        await kernel.until_status("home", "running")
        last = StoredState("home.desk", "Desk", ("hello.lamp",), False, {"on": True}, 1.0)
        await LastStates(kernel.database).save([last])

        await kernel.supervisor.remove("home")

        assert await kernel.rows.get("home") is None
        assert await kernel.store("home").get("started") is None
        assert await LastStates(kernel.database).load() == []
        assert kernel.registry.state("home.desk") is None
        with pytest.raises(NotFound):
            await kernel.call("home.desk", "hello.lamp.switch", {"on": True})
        with pytest.raises(NotFound):
            await kernel.supervisor.get("home")


async def test_a_connection_of_a_plugin_no_longer_installed_is_in_error(tmp_path: Path) -> None:
    await store_rows(tmp_path, StoredConnection("gone", "vanished", True, {}, {}))

    async with supervising(tmp_path, [HELLO]) as kernel:
        info = await kernel.supervisor.get("gone")
        assert (info.status, info.problem) == ("error", "plugin vanished is not installed")


async def test_unknown_connections_are_not_found(tmp_path: Path) -> None:
    async with supervising(tmp_path, [HELLO]) as kernel:
        with pytest.raises(NotFound):
            await kernel.supervisor.change("nowhere", {})
        with pytest.raises(NotFound):
            await kernel.supervisor.set_enabled("nowhere", True)
        with pytest.raises(NotFound):
            await kernel.supervisor.remove("nowhere")


async def test_a_save_under_way_finishes_before_a_settings_change(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    held = asyncio.Event()
    async with supervising(tmp_path, [HELLO]) as kernel:
        await kernel.supervisor.add("hello", {"greeting": "hey", "token": "old"}, connection="home")
        await kernel.until_status("home", "running")
        monkeypatch.setattr(Hello, "held", held)
        # Another writer holds the database, so the connection's save waits inside it.
        with closing(sqlite3.connect(tmp_path / "shelter.db", isolation_level=None)) as writer:
            writer.execute("BEGIN IMMEDIATE")
            async with asyncio.TaskGroup() as group:
                group.create_task(kernel.call("home", "hello.rotate", {"token": "new"}))
                await held.wait()
                group.create_task(kernel.supervisor.change("home", {"greeting": "yo"}))
                await kernel.until_status("home", "stopped")
                # Without waiting for the save, the change would be stored first.
                await asyncio.sleep(0.02)
                writer.execute("COMMIT")

        stored = await kernel.rows.get("home")
        assert stored is not None
        assert stored.settings == {"greeting": "yo", "token": "new", "lamps": ["desk"]}


async def test_a_stopped_connection_cannot_save_its_settings(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    hold, held = asyncio.Event(), asyncio.Event()
    monkeypatch.setattr(Hello, "hold", hold)
    monkeypatch.setattr(Hello, "held", held)
    async with supervising(tmp_path, [HELLO]) as kernel:
        await kernel.supervisor.add("hello", {"token": "old"}, connection="home")
        await kernel.until_status("home", "running")

        with pytest.raises(ExceptionGroup) as raised:
            async with asyncio.TaskGroup() as group:
                group.create_task(kernel.call("home", "hello.rotate_later", {"token": "new"}))
                await held.wait()
                await kernel.supervisor.set_enabled("home", False)
                hold.set()

        assert raised.group_contains(ConnectionUnavailable, match="home")
        stored = await kernel.rows.get("home")
        assert stored is not None and stored.settings["token"] == "old"


async def test_a_row_being_started_lists_as_stopped(tmp_path: Path) -> None:
    async with supervising(tmp_path, [HELLO]) as kernel:
        # As between a change storing its row and starting the connection again.
        await kernel.rows.add(StoredConnection("home", "hello", True, {}, {}))

        assert await kernel.status("home") == "stopped"


async def test_operations_of_a_plugin_with_no_running_connection_are_known(
    tmp_path: Path,
) -> None:
    async with supervising(tmp_path, [HELLO]) as kernel:
        await kernel.supervisor.add("hello", {}, connection="home", enabled=False)

        catalog = kernel.operations.catalog
        assert catalog.spec("hello.lamp.switch").meta.kind == "action"
        assert catalog.spec("hello.greeting").meta.kind == "query"
        assert catalog.spec("hello.forget_token").meta.confirm
        assert kernel.supervisor.plugins() == {"home": "hello"}
        with pytest.raises(ConnectionUnavailable):
            await kernel.call("home", "hello.greeting")


async def test_a_guest_override_is_stored_and_outlives_a_restart(tmp_path: Path) -> None:
    async with supervising(tmp_path, [HELLO]) as kernel:
        await kernel.supervisor.add("hello", {})
        await kernel.until_status("hello", "running")

        await kernel.supervisor.set_guests("hello.desk", True)

        stored = await kernel.rows.get("hello")
        assert stored is not None and stored.guests == {"desk": True}
        assert guests_of(kernel, "hello.desk")

    async with supervising(tmp_path, [HELLO]) as again:
        await again.until_status("hello", "running")
        assert guests_of(again, "hello.desk")


async def test_an_override_of_an_entity_no_longer_known_can_be_cleared(tmp_path: Path) -> None:
    await store_rows(tmp_path, StoredConnection("old", "hello", False, {}, {"gone": True}))

    async with supervising(tmp_path, [HELLO]) as kernel:
        with pytest.raises(NotFound):
            await kernel.supervisor.set_guests("old.gone", True)
        await kernel.supervisor.set_guests("old.gone", None)

        stored = await kernel.rows.get("old")
        assert stored is not None and stored.guests == {}


async def test_the_connection_listener_hears_of_each_change(tmp_path: Path) -> None:
    async with supervising(tmp_path, [HELLO]) as kernel:
        heard: list[str] = []
        kernel.supervisor.watch(heard.append)

        await kernel.supervisor.add("hello", {}, connection="home")
        await kernel.until_status("home", "running")
        heard.clear()
        await kernel.supervisor.set_guests("home.desk", True)

        assert heard == ["home"]


def guests_of(kernel: Kernel, entity_id: str) -> bool:
    info = kernel.registry.info(entity_id)
    assert info is not None
    return info.guests
