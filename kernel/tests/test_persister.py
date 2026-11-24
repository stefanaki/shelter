import asyncio
import sqlite3
from collections.abc import AsyncIterator
from contextlib import closing
from pathlib import Path

import pytest
from pydantic import JsonValue
from shelter.db import Database, LastStates, StoredState
from shelter.registry import Persister, Registry
from shelter_core import Entity, State


class LampState(State):
    on: bool


class Lamp(Entity[LampState], package="hello"):
    def __init__(self, local_id: str, guests: bool = False) -> None:
        super().__init__(local_id, name="Desk", guests=guests)


class Light(Entity[LampState], package="media"):
    pass


class Bulb(Light, package="hello"):
    def __init__(self, local_id: str) -> None:
        super().__init__(local_id, name="Bulb")


TYPES: dict[str, type[Entity[State]]] = {"hello.lamp": Lamp, "hello.bulb": Bulb}


class Clock:
    def __init__(self) -> None:
        self.now = 100.0

    def __call__(self) -> float:
        return self.now


@pytest.fixture
async def rows(tmp_path: Path) -> AsyncIterator[LastStates]:
    db = await Database.open(tmp_path / "shelter.db")
    yield LastStates(db)
    await db.close()


@pytest.fixture
def clock() -> Clock:
    return Clock()


@pytest.fixture
def registry(clock: Clock) -> Registry:
    return Registry(clock)


@pytest.fixture
def persister(registry: Registry, rows: LastStates) -> Persister:
    return Persister(registry, rows, TYPES, interval=0.01)


def rename(path: Path, table: str, to: str) -> None:
    with closing(sqlite3.connect(path)) as db:
        db.execute(f"ALTER TABLE {table} RENAME TO {to}")
        db.commit()


def desk(value: dict[str, JsonValue], at: float, *, guests: bool = False) -> StoredState:
    return StoredState("hello.desk", "Desk", ("hello.lamp",), guests, value, at)


async def saved(rows: LastStates) -> dict[str, StoredState]:
    return {row.entity_id: row for row in await rows.load()}


async def test_flush_saves_the_latest_live_values(
    registry: Registry, persister: Persister, rows: LastStates, clock: Clock
) -> None:
    lamp, bulb = Lamp("desk", guests=True), Bulb("hall")
    registry.add("hello", lamp)
    registry.add("hello", bulb)
    lamp.state = LampState(on=True)
    clock.now = 101.0
    lamp.state = LampState(on=False)
    bulb.state = LampState(on=True)

    await persister.flush()

    assert await saved(rows) == {
        "hello.desk": desk({"on": False}, 101.0, guests=True),
        "hello.hall": StoredState(
            "hello.hall", "Bulb", ("hello.bulb", "media.light"), False, {"on": True}, 101.0
        ),
    }


async def test_flush_writes_only_what_changed(
    registry: Registry, persister: Persister, rows: LastStates
) -> None:
    lamp = Lamp("desk")
    registry.add("hello", lamp)
    lamp.state = LampState(on=True)
    await persister.flush()
    await rows.save([desk({"on": False}, 1.0)])

    await persister.flush()

    assert (await saved(rows))["hello.desk"].value == {"on": False}


async def test_offline_keeps_the_last_live_value(
    registry: Registry, persister: Persister, rows: LastStates, clock: Clock
) -> None:
    lamp, gone = Lamp("desk"), Lamp("gone")
    registry.add("hello", lamp)
    registry.add("hello", gone)
    lamp.state = LampState(on=True)
    clock.now = 200.0
    lamp.offline()
    gone.offline()

    await persister.flush()

    assert await saved(rows) == {"hello.desk": desk({"on": True}, 100.0)}


async def test_a_removed_entity_is_not_saved_and_its_saved_value_goes(
    registry: Registry, persister: Persister, rows: LastStates
) -> None:
    await rows.save([desk({"on": True}, 1.0)])
    lamp, hall = Lamp("desk"), Lamp("hall")
    registry.add("hello", lamp)
    registry.add("hello", hall)
    lamp.state = LampState(on=False)
    hall.state = LampState(on=False)
    registry.remove("hello.desk")
    registry.remove("hello.hall")

    await persister.flush()

    assert await saved(rows) == {}


async def test_an_entity_added_again_keeps_its_saved_value(
    registry: Registry, persister: Persister, rows: LastStates
) -> None:
    await rows.save([desk({"on": True}, 1.0)])
    registry.add("hello", Lamp("desk"))
    registry.remove("hello.desk")
    registry.add("hello", Lamp("desk"))

    await persister.flush()

    assert set(await saved(rows)) == {"hello.desk"}


async def test_a_disabled_connection_keeps_its_saved_values(
    registry: Registry, persister: Persister, rows: LastStates
) -> None:
    await rows.save([StoredState("hello.hall", "Hall", ("hello.lamp",), False, {"on": True}, 1.0)])
    await persister.restore()
    lamp = Lamp("desk")
    registry.add("hello", lamp)
    lamp.state = LampState(on=False)
    registry.stopped("hello")
    registry.disabled("hello")

    await persister.flush()

    assert set(await saved(rows)) == {"hello.desk", "hello.hall"}
    assert (await saved(rows))["hello.desk"].value == {"on": False}


async def test_a_disabled_connection_that_is_removed_loses_its_saved_values(
    registry: Registry, persister: Persister, rows: LastStates
) -> None:
    await rows.save([desk({"on": True}, 1.0)])
    await persister.restore()
    registry.disabled("hello")
    await persister.flush()

    registry.forget("hello")
    await persister.flush()

    assert await saved(rows) == {}


async def test_restore_puts_saved_values_back_as_restored(
    registry: Registry, persister: Persister, rows: LastStates
) -> None:
    await rows.save(
        [
            desk({"on": True}, 50.0, guests=True),
            StoredState(
                "hello.hall", "Hall", ("hello.bulb", "media.light"), False, {"on": False}, 60.0
            ),
        ]
    )

    assert await persister.restore() == 2

    state = registry.state("hello.desk")
    assert state is not None
    assert (state.value, state.status, state.at) == (LampState(on=True), "restored", 50.0)
    assert [(e.id, e.name, e.types, e.guests) for e in registry.entities()] == [
        ("hello.desk", "Desk", ("hello.lamp",), True),
        ("hello.hall", "Hall", ("hello.bulb", "media.light"), False),
    ]


async def test_restore_drops_a_value_whose_type_is_gone_or_that_no_longer_fits(
    registry: Registry, persister: Persister, rows: LastStates, caplog: pytest.LogCaptureFixture
) -> None:
    await rows.save(
        [
            StoredState("gone.thing", "Thing", ("gone.thing",), False, {"x": 1}, 50.0),
            StoredState(
                "hello.old", "Old", ("hello.lamp",), False, {"on": True, "colour": "red"}, 50.0
            ),
            desk({"on": True}, 50.0),
        ]
    )

    assert await persister.restore() == 1
    assert registry.state("gone.thing") is None
    assert registry.state("hello.old") is None
    assert [e.id for e in registry.entities()] == ["hello.desk"]
    assert "hello.old" in caplog.text


async def test_restore_takes_the_type_ids_of_the_class_now(
    registry: Registry, persister: Persister, rows: LastStates
) -> None:
    await rows.save([StoredState("hello.hall", "Hall", ("hello.bulb",), False, {"on": True}, 50.0)])

    await persister.restore()

    assert [e.types for e in registry.entities()] == [("hello.bulb", "media.light")]


async def test_a_restored_value_is_not_saved_again(
    registry: Registry, persister: Persister, rows: LastStates
) -> None:
    await rows.save([desk({"on": True}, 50.0)])
    await persister.restore()
    await rows.save([desk({"on": False}, 60.0)])

    await persister.flush()

    assert (await saved(rows))["hello.desk"].value == {"on": False}


async def test_run_flushes_on_its_interval(
    registry: Registry, persister: Persister, rows: LastStates
) -> None:
    async with asyncio.TaskGroup() as group:
        task = group.create_task(persister.run())
        lamp = Lamp("desk")
        registry.add("hello", lamp)
        lamp.state = LampState(on=True)
        # Ten intervals: long enough for a flush, before the one on cancel.
        await asyncio.sleep(0.1)
        assert set(await saved(rows)) == {"hello.desk"}
        task.cancel()


async def test_shutdown_flushes_what_is_left(registry: Registry, rows: LastStates) -> None:
    persister = Persister(registry, rows, TYPES, interval=3600)

    async with asyncio.TaskGroup() as group:
        task = group.create_task(persister.run())
        await asyncio.sleep(0)
        lamp = Lamp("desk")
        registry.add("hello", lamp)
        lamp.state = LampState(on=True)
        task.cancel()

    assert set(await saved(rows)) == {"hello.desk"}


async def test_a_failed_flush_keeps_the_changes(
    registry: Registry, persister: Persister, rows: LastStates, tmp_path: Path
) -> None:
    await rows.save([StoredState("hello.hall", "Hall", ("hello.lamp",), False, {"on": True}, 1.0)])
    lamp = Lamp("desk")
    registry.add("hello", lamp)
    lamp.state = LampState(on=True)
    registry.add("hello", Lamp("hall"))
    registry.remove("hello.hall")
    rename(tmp_path / "shelter.db", "last_states", "moved")
    with pytest.raises(Exception, match="last_states"):
        await persister.flush()
    rename(tmp_path / "shelter.db", "moved", "last_states")

    await persister.flush()

    assert set(await saved(rows)) == {"hello.desk"}
