import stat
import time
from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from shelter.db import (
    ConnectionKV,
    ConnectionRows,
    Database,
    LastStates,
    StoredConnection,
    StoredState,
)
from shelter.db.tables import Base
from shelter_core import NotFound
from sqlalchemy import Connection, create_engine, inspect


@pytest.fixture
async def db(tmp_path: Path) -> AsyncIterator[Database]:
    db = await Database.open(tmp_path / "data" / "shelter.db")
    yield db
    await db.close()


async def test_migrations_run_from_empty_and_match_the_tables(db: Database, tmp_path: Path) -> None:
    engine = create_engine(f"sqlite:///{tmp_path / 'data' / 'shelter.db'}")

    def diff(connection: Connection) -> list[object]:
        return list(compare_metadata(MigrationContext.configure(connection), Base.metadata))

    with engine.connect() as connection:
        tables = set(inspect(connection).get_table_names())
        assert diff(connection) == []
    engine.dispose()
    assert {
        "connections",
        "connection_kv",
        "last_states",
        "clients",
        "automations",
        "automation_runs",
        "agent_sessions",
        "agent_runs",
        "agent_facts",
    } <= tables


async def test_the_file_is_private(db: Database, tmp_path: Path) -> None:
    data = tmp_path / "data"

    assert stat.S_IMODE((data / "shelter.db").stat().st_mode) == 0o600
    assert stat.S_IMODE(data.stat().st_mode) == 0o700


async def test_opening_again_keeps_the_data(tmp_path: Path) -> None:
    path = tmp_path / "shelter.db"
    first = await Database.open(path)
    await LastStates(first).save([StoredState("a.b", "t", {"on": True}, 1.0)])
    await first.close()

    again = await Database.open(path)
    try:
        assert await LastStates(again).load() == [StoredState("a.b", "t", {"on": True}, 1.0)]
    finally:
        await again.close()


async def test_save_inserts_and_replaces(db: Database) -> None:
    states = LastStates(db)
    await states.save([StoredState("a.one", "t", {"on": True}, 1.0)])
    await states.save(
        [
            StoredState("a.one", "t", {"on": False}, 2.0),
            StoredState("a.two", "u", {"level": 3}, 2.0),
        ]
    )
    await states.save([])

    assert sorted(await states.load(), key=lambda row: row.entity_id) == [
        StoredState("a.one", "t", {"on": False}, 2.0),
        StoredState("a.two", "u", {"level": 3}, 2.0),
    ]


async def test_opening_tightens_a_loose_file(tmp_path: Path) -> None:
    path = tmp_path / "shelter.db"
    path.touch(mode=0o644)
    path.chmod(0o644)

    db = await Database.open(path)
    await db.close()

    assert stat.S_IMODE(path.stat().st_mode) == 0o600


async def test_a_connection_store_keeps_values_by_connection(db: Database) -> None:
    home, cabin = ConnectionKV(db).store("home"), ConnectionKV(db).store("cabin")
    await home.set("token", {"access": "a"})
    await home.set("token", {"access": "b"})
    await cabin.set("token", "c")
    await home.set("gone", 1)
    await home.delete("gone")
    await home.delete("never")

    assert await home.get("token") == {"access": "b"}
    assert await cabin.get("token") == "c"
    assert await home.get("gone") is None


async def test_connection_rows_keep_the_order_they_were_added_in(db: Database) -> None:
    rows = ConnectionRows(db, time.time)
    await rows.add(StoredConnection("zeta", "hello", True, {"token": "t"}, {}))
    await rows.add(StoredConnection("alpha", "hello", False, {}, {"desk": True}))

    assert list(await rows.load()) == ["zeta", "alpha"]
    assert await rows.get("alpha") == StoredConnection("alpha", "hello", False, {}, {"desk": True})
    assert await rows.get("nowhere") is None


async def test_a_connection_row_changes_its_settings_and_enabled(db: Database) -> None:
    rows = ConnectionRows(db, time.time)
    await rows.add(StoredConnection("home", "hello", True, {"token": "t"}, {}))

    await rows.save_settings("home", {"token": "u"})
    await rows.set_enabled("home", False)

    assert await rows.get("home") == StoredConnection("home", "hello", False, {"token": "u"}, {})


async def test_changing_a_missing_connection_row_is_not_found(db: Database) -> None:
    rows = ConnectionRows(db, time.time)

    with pytest.raises(NotFound, match="home"):
        await rows.save_settings("home", {})
    with pytest.raises(NotFound, match="home"):
        await rows.set_enabled("home", True)


async def test_removing_a_connection_deletes_its_storage_and_last_states(db: Database) -> None:
    rows = ConnectionRows(db, time.time)
    # `_` is a LIKE wildcard: `home_1` must not take `homex1`'s rows with it.
    for connection in ("home_1", "homex1"):
        await rows.add(StoredConnection(connection, "hello", True, {}, {}))
        await ConnectionKV(db).store(connection).set("token", "t")
        await LastStates(db).save([StoredState(f"{connection}.desk", "t", {"on": True}, 1.0)])

    await rows.remove("home_1")

    assert list(await rows.load()) == ["homex1"]
    assert await ConnectionKV(db).store("home_1").get("token") is None
    assert await ConnectionKV(db).store("homex1").get("token") == "t"
    assert [s.entity_id for s in await LastStates(db).load()] == ["homex1.desk"]
