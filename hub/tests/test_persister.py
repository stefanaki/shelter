import asyncio
import sqlite3
from collections.abc import AsyncIterator
from contextlib import closing
from pathlib import Path

import pytest
from shelter.db import Database, LastStates, StoredState
from shelter.persister import Persister
from shelter.state import State
from shelter_core import EntityType


class Lamp(EntityType):
    on: bool


class Gauge(EntityType, contract=True):
    level: int


TYPES: dict[str, type[EntityType]] = {"hello.lamp": Lamp, "gauge": Gauge}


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
def state(clock: Clock) -> State:
    return State(clock)


@pytest.fixture
def persister(state: State, rows: LastStates) -> Persister:
    return Persister(state, rows, TYPES, interval=0.01)


def rename(path: Path, table: str, to: str) -> None:
    with closing(sqlite3.connect(path)) as db:
        db.execute(f"ALTER TABLE {table} RENAME TO {to}")
        db.commit()


async def saved(rows: LastStates) -> dict[str, StoredState]:
    return {row.entity_id: row for row in await rows.load()}


async def test_flush_saves_the_latest_live_values(
    state: State, persister: Persister, rows: LastStates, clock: Clock
) -> None:
    state.set("hello.desk", Lamp(on=True))
    clock.now = 101.0
    state.set("hello.desk", Lamp(on=False))
    state.set("meter.tank", Gauge(level=4))

    await persister.flush()

    assert await saved(rows) == {
        "hello.desk": StoredState("hello.desk", "hello.lamp", {"on": False}, 101.0),
        "meter.tank": StoredState("meter.tank", "gauge", {"level": 4}, 101.0),
    }


async def test_flush_writes_only_what_changed(
    state: State, persister: Persister, rows: LastStates
) -> None:
    state.set("hello.desk", Lamp(on=True))
    await persister.flush()
    await rows.save([StoredState("hello.desk", "hello.lamp", {"on": False}, 1.0)])

    await persister.flush()

    assert (await saved(rows))["hello.desk"].value == {"on": False}


async def test_offline_keeps_the_last_live_value(
    state: State, persister: Persister, rows: LastStates, clock: Clock
) -> None:
    state.set("hello.desk", Lamp(on=True))
    clock.now = 200.0
    state.offline("hello.desk")
    state.offline("hello.gone")

    await persister.flush()

    assert await saved(rows) == {
        "hello.desk": StoredState("hello.desk", "hello.lamp", {"on": True}, 100.0)
    }


async def test_a_forgotten_entity_is_not_saved(
    state: State, persister: Persister, rows: LastStates
) -> None:
    state.set("hello.desk", Lamp(on=True))
    state.forget("hello.desk")

    await persister.flush()

    assert await saved(rows) == {}


async def test_a_value_of_an_unknown_type_is_skipped(
    state: State, persister: Persister, rows: LastStates
) -> None:
    class Other(EntityType):
        x: int

    state.set("other.thing", Other(x=1))
    state.set("hello.desk", Lamp(on=True))

    await persister.flush()

    assert set(await saved(rows)) == {"hello.desk"}


async def test_restore_puts_saved_values_back_as_restored(
    state: State, persister: Persister, rows: LastStates
) -> None:
    await rows.save(
        [
            StoredState("hello.desk", "hello.lamp", {"on": True}, 50.0),
            StoredState("meter.tank", "gauge", {"level": 4}, 60.0),
        ]
    )

    assert await persister.restore() == 2

    desk = state.get("hello.desk")
    assert desk is not None
    assert (desk.value, desk.status, desk.at) == (Lamp(on=True), "restored", 50.0)
    tank = state.get("meter.tank")
    assert tank is not None and tank.value == Gauge(level=4)


async def test_restore_skips_unknown_types_and_stale_values(
    state: State, persister: Persister, rows: LastStates
) -> None:
    await rows.save(
        [
            StoredState("gone.thing", "gone.thing", {"x": 1}, 50.0),
            StoredState("hello.old", "hello.lamp", {"on": True, "colour": "red"}, 50.0),
            StoredState("hello.desk", "hello.lamp", {"on": True}, 50.0),
        ]
    )

    assert await persister.restore() == 1
    assert state.get("gone.thing") is None
    assert state.get("hello.old") is None


async def test_a_restored_value_is_not_saved_again(
    state: State, persister: Persister, rows: LastStates
) -> None:
    await rows.save([StoredState("hello.desk", "hello.lamp", {"on": True}, 50.0)])
    await persister.restore()
    await rows.save([StoredState("hello.desk", "hello.lamp", {"on": False}, 60.0)])

    await persister.flush()

    assert (await saved(rows))["hello.desk"].value == {"on": False}


async def test_run_flushes_on_its_interval(
    state: State, persister: Persister, rows: LastStates
) -> None:
    async with asyncio.TaskGroup() as group:
        task = group.create_task(persister.run())
        state.set("hello.desk", Lamp(on=True))
        # Ten intervals: long enough for a flush, before the one on cancel.
        await asyncio.sleep(0.1)
        assert set(await saved(rows)) == {"hello.desk"}
        task.cancel()


async def test_shutdown_flushes_what_is_left(state: State, rows: LastStates) -> None:
    persister = Persister(state, rows, TYPES, interval=3600)

    async with asyncio.TaskGroup() as group:
        task = group.create_task(persister.run())
        await asyncio.sleep(0)
        state.set("hello.desk", Lamp(on=True))
        task.cancel()

    assert set(await saved(rows)) == {"hello.desk"}


async def test_a_failed_flush_keeps_the_changes(
    state: State, persister: Persister, rows: LastStates, tmp_path: Path
) -> None:
    state.set("hello.desk", Lamp(on=True))
    rename(tmp_path / "shelter.db", "last_states", "moved")
    with pytest.raises(Exception, match="last_states"):
        await persister.flush()
    rename(tmp_path / "shelter.db", "moved", "last_states")

    await persister.flush()

    assert set(await saved(rows)) == {"hello.desk"}
