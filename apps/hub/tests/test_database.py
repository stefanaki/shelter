import sqlite3
import stat
import time
from collections.abc import AsyncIterator
from contextlib import closing
from pathlib import Path

import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.config import Config as AlembicConfig
from alembic.migration import MigrationContext
from pydantic import BaseModel
from shelter.db import (
    ClientRows,
    ConnectionRows,
    Database,
    LastStates,
    StoredClient,
    StoredConnection,
    StoredState,
    Stores,
)
from shelter.db.database import MIGRATIONS
from shelter.db.tables import Base
from shelter_core import ConfigError, NotFound, OperationTimeout
from sqlalchemy import Connection, create_engine, inspect

V2_SCHEMA = Path(__file__).parent / "v2_schema.sql"


class StoredNote(BaseModel):
    text: str = ""


@pytest.fixture
async def db(tmp_path: Path) -> AsyncIterator[Database]:
    db = await Database.open(tmp_path / "data" / "shelter.db")
    yield db
    await db.close()


def schema(path: Path) -> set[tuple[str, str, str]]:
    with closing(sqlite3.connect(path)) as connection:
        rows = connection.execute("SELECT type, name, sql FROM sqlite_master WHERE sql NOT NULL")
        return set(rows)


def rows(path: Path, table: str) -> list[tuple[object, ...]]:
    with closing(sqlite3.connect(path)) as connection:
        return connection.execute(f"SELECT * FROM {table}").fetchall()


def v2_database(path: Path, sql: str) -> None:
    """A database as v2 left it at its last migration, with the rows `sql` inserts."""
    with closing(sqlite3.connect(path)) as connection:
        connection.executescript(V2_SCHEMA.read_text())
        connection.executescript(sql)


V2_TABLES = {
    "automations",
    "automation_runs",
    "agent_sessions",
    "agent_runs",
    "agent_facts",
    "push_subscriptions",
}

# A v2 home's own rows, which v3 keeps.
V2_HOME = """
    INSERT INTO connections VALUES
        ('tapo', 'tapo', 1, '{"email": "a@b.c", "password": "secret"}',
         '{"plug": true}', 10.0, 11.0),
        ('spotify', 'spotify', 0, '{"refresh_token": "rt"}', '{}', 20.0, 20.0);
    INSERT INTO connection_kv VALUES ('spotify', 'device', '"kitchen"');
    INSERT INTO clients VALUES
        ('phone', 'Phone', 'owner', 'hash-1', 1.0, 5.0, NULL),
        ('tv', 'TV', 'guest', 'hash-2', 2.0, NULL, NULL),
        ('old', 'Old', 'guest', 'hash-3', 0.5, NULL, 3.0);
    INSERT INTO last_states VALUES ('tapo.plug', 'tapo.plug', '{"on": true}', 9.0);
"""


def migrate_to(path: Path, revision: str) -> None:
    config = AlembicConfig()
    config.set_main_option("script_location", str(MIGRATIONS))
    config.set_main_option("sqlalchemy.url", f"sqlite:///{path}")
    command.upgrade(config, revision)


def test_the_first_four_migrations_build_v2s_schema(tmp_path: Path) -> None:
    migrate_to(tmp_path / "migrated.db", "0004")
    v2_database(tmp_path / "v2.db", V2_HOME)

    assert schema(tmp_path / "migrated.db") == schema(tmp_path / "v2.db")


async def test_a_v2_database_keeps_its_connections_clients_and_store(tmp_path: Path) -> None:
    path = tmp_path / "shelter.db"
    v2_database(path, V2_HOME)

    db = await Database.open(path)
    try:
        connections = await ConnectionRows(db, time.time).load()
        clients = await ClientRows(db).load()
        device = await Stores(db, time.time).store("spotify").get("device")
        states = await LastStates(db).load()
    finally:
        await db.close()

    assert connections == {
        "tapo": StoredConnection(
            "tapo", "tapo", True, {"email": "a@b.c", "password": "secret"}, {"plug": True}
        ),
        "spotify": StoredConnection("spotify", "spotify", False, {"refresh_token": "rt"}, {}),
    }
    assert clients == [
        StoredClient("phone", "Phone", "owner", "hash-1", 1.0, 5.0),
        StoredClient("tv", "TV", "guest", "hash-2", 2.0, None),
    ]
    assert device == "kitchen"
    # v2's values are of v2's types; each plugin sets its state again when it starts.
    assert states == []
    with closing(sqlite3.connect(path)) as connection:
        tables = {row[0] for row in connection.execute("SELECT name FROM sqlite_master")}
    assert tables.isdisjoint(V2_TABLES)


@pytest.mark.parametrize(
    "row",
    [
        "INSERT INTO automations VALUES ('night', 'Night', 1, '[]', '[]', '[]', 1.0, 1.0)",
        "INSERT INTO automation_runs VALUES ('r1', 'night', 'Night', 'manual', 2.0, 0.1, 'ok', "
        "'[]')",
        "INSERT INTO agent_sessions VALUES ('s1', 'phone', 1.0, 2.0)",
        "INSERT INTO agent_runs VALUES ('a1', 's1', 'phone', 'owner', 'm', 1.0, 1.0, 'ok', '', "
        "0, 'hi', 'hello', '[]', '[]', '[]', 1, 1)",
        "INSERT INTO agent_facts VALUES (1, 'The cat is Rex', 1.0, NULL)",
        "INSERT INTO push_subscriptions VALUES ('p1', 'phone', 'https://push', 'k', 'a', 1.0)",
    ],
)
async def test_the_hub_refuses_a_v2_database_with_plugin_rows(tmp_path: Path, row: str) -> None:
    path = tmp_path / "shelter.db"
    v2_database(path, row)

    with pytest.raises(ConfigError, match="holds data"):
        await Database.open(path)

    assert rows(path, "alembic_version") == [("0006",)]


async def test_last_states_saved_without_a_name_are_dropped(tmp_path: Path) -> None:
    path = tmp_path / "shelter.db"
    migrate_to(path, "0005")
    with closing(sqlite3.connect(path)) as connection:
        connection.execute(
            "INSERT INTO last_states VALUES ('tapo.plug', '{\"on\": true}', 9.0, '[\"tapo.plug\"]')"
        )
        connection.commit()

    db = await Database.open(path)
    try:
        assert await LastStates(db).load() == []
    finally:
        await db.close()


async def test_migrations_run_from_empty_and_match_the_tables(db: Database, tmp_path: Path) -> None:
    engine = create_engine(f"sqlite:///{tmp_path / 'data' / 'shelter.db'}")

    def diff(connection: Connection) -> list[object]:
        context = MigrationContext.configure(connection)
        return list(compare_metadata(context, Base.metadata))

    with engine.connect() as connection:
        tables = set(inspect(connection).get_table_names())
        assert diff(connection) == []
    engine.dispose()
    assert tables == {
        "alembic_version",
        "connections",
        "connection_kv",
        "last_states",
        "clients",
        "records",
    }


async def test_the_file_is_private(db: Database, tmp_path: Path) -> None:
    data = tmp_path / "data"

    assert stat.S_IMODE((data / "shelter.db").stat().st_mode) == 0o600
    assert stat.S_IMODE(data.stat().st_mode) == 0o700


async def test_opening_tightens_a_loose_file(tmp_path: Path) -> None:
    path = tmp_path / "shelter.db"
    path.touch(mode=0o644)
    path.chmod(0o644)

    db = await Database.open(path)
    await db.close()

    assert stat.S_IMODE(path.stat().st_mode) == 0o600


async def test_opening_again_keeps_the_data(tmp_path: Path) -> None:
    path = tmp_path / "shelter.db"
    first = await Database.open(path)
    await LastStates(first).save([StoredState("a.b", "B", ("a.t",), False, {"on": True}, 1.0)])
    await first.close()

    again = await Database.open(path)
    try:
        assert await LastStates(again).load() == [
            StoredState("a.b", "B", ("a.t",), False, {"on": True}, 1.0)
        ]
    finally:
        await again.close()


async def test_a_call_that_waits_too_long_for_the_database_times_out(tmp_path: Path) -> None:
    path = tmp_path / "shelter.db"
    bound = 0.3
    db = Database(path, timeout=bound)
    await db.prepare()
    store = Stores(db, time.time).store("home")
    with closing(sqlite3.connect(path, isolation_level=None)) as other:
        other.execute("BEGIN EXCLUSIVE")
        started = time.monotonic()
        try:
            with pytest.raises(OperationTimeout, match="database"):
                await store.set("key", 1)
            waited = time.monotonic() - started
        finally:
            other.execute("ROLLBACK")

    assert bound <= waited < bound + 0.5

    await store.set("key", 2)
    assert await store.get("key") == 2
    await db.close()


async def test_last_states_keep_their_entity_and_save_inserts_and_replaces(
    db: Database,
) -> None:
    states = LastStates(db)
    await states.save([StoredState("a.one", "One", ("a.light", "light"), True, {"on": True}, 1.0)])
    await states.save(
        [
            StoredState("a.one", "Lamp", ("a.light", "light"), False, {"on": False}, 2.0),
            StoredState("a.two", "Two", ("a.dimmer",), False, {"level": 3}, 2.0),
        ]
    )
    await states.save([])

    assert sorted(await states.load(), key=lambda row: row.entity_id) == [
        StoredState("a.one", "Lamp", ("a.light", "light"), False, {"on": False}, 2.0),
        StoredState("a.two", "Two", ("a.dimmer",), False, {"level": 3}, 2.0),
    ]


async def test_last_states_save_and_delete_together(db: Database) -> None:
    states = LastStates(db)
    await states.save(
        [StoredState(f"a.{n}", n, ("a.light",), False, {"on": True}, 1.0) for n in "xyz"]
    )

    await states.save(
        [StoredState("a.w", "w", ("a.light",), False, {"on": True}, 2.0)],
        delete=["a.x", "a.z", "a.none"],
    )
    await states.save([], delete=[])

    assert sorted(s.entity_id for s in await states.load()) == ["a.w", "a.y"]


async def test_connection_rows_keep_the_order_they_were_added_in(db: Database) -> None:
    rows = ConnectionRows(db, time.time)
    await rows.add(StoredConnection("zeta", "hello", True, {"token": "t"}, {}))
    await rows.add(StoredConnection("alpha", "hello", False, {}, {"desk": True}))

    assert list(await rows.load()) == ["zeta", "alpha"]
    assert await rows.get("alpha") == StoredConnection("alpha", "hello", False, {}, {"desk": True})
    assert await rows.get("nowhere") is None


async def test_a_connection_row_changes_its_settings_enabled_and_guests(db: Database) -> None:
    rows = ConnectionRows(db, time.time)
    await rows.add(StoredConnection("home", "hello", True, {"token": "t"}, {}))

    await rows.save_settings("home", {"token": "u"})
    await rows.set_enabled("home", False)
    await rows.set_guests("home", {"desk": False})

    assert await rows.get("home") == StoredConnection(
        "home", "hello", False, {"token": "u"}, {"desk": False}
    )


async def test_a_connection_row_keeps_the_name_its_owner_gave_it(db: Database) -> None:
    rows = ConnectionRows(db, time.time)
    await rows.add(StoredConnection("tapo_desk", "tapo", True, {}, {}, name="Office"))
    await rows.add(StoredConnection("tapo", "tapo", True, {}, {}))

    assert (await rows.get("tapo_desk"), await rows.get("tapo")) == (
        StoredConnection("tapo_desk", "tapo", True, {}, {}, name="Office"),
        StoredConnection("tapo", "tapo", True, {}, {}, name=None),
    )
    await rows.set_name("tapo_desk", None)
    await rows.set_name("tapo", "Living room")

    assert (await rows.get("tapo_desk"), await rows.get("tapo")) == (
        StoredConnection("tapo_desk", "tapo", True, {}, {}, name=None),
        StoredConnection("tapo", "tapo", True, {}, {}, name="Living room"),
    )
    with pytest.raises(NotFound, match="nowhere"):
        await rows.set_name("nowhere", "Attic")


# 0008 is where hubs that ran an earlier build stand.
@pytest.mark.parametrize("revision", ["0007", "0008"])
async def test_connections_stored_before_names_load_with_none(
    tmp_path: Path, revision: str
) -> None:
    path = tmp_path / "shelter.db"
    migrate_to(path, revision)
    with closing(sqlite3.connect(path)) as connection:
        connection.execute(
            "INSERT INTO connections VALUES ('tapo_desk', 'tapo', 1, '{}', '{}', 1.0, 1.0)"
        )
        connection.commit()

    db = await Database.open(path)
    try:
        # The hub names it as it did before: its plugin's name and the rest of its id.
        assert await ConnectionRows(db, time.time).load() == {
            "tapo_desk": StoredConnection("tapo_desk", "tapo", True, {}, {}, name=None)
        }
    finally:
        await db.close()


async def test_changing_a_missing_connection_row_is_not_found(db: Database) -> None:
    rows = ConnectionRows(db, time.time)

    with pytest.raises(NotFound, match="home"):
        await rows.save_settings("home", {})
    with pytest.raises(NotFound, match="home"):
        await rows.set_enabled("home", True)


async def test_removing_a_connection_deletes_its_store_and_last_states(db: Database) -> None:
    rows = ConnectionRows(db, time.time)
    stores = Stores(db, time.time)
    # `_` is a LIKE wildcard: `home_1` must not take `homex1`'s rows with it.
    for connection in ("home_1", "homex1"):
        await rows.add(StoredConnection(connection, "hello", True, {}, {}))
        await stores.store(connection).set("token", "t")
        await stores.store(connection).collection("notes", StoredNote).put("n", StoredNote())
        await LastStates(db).save(
            [StoredState(f"{connection}.desk", "Desk", ("t",), False, {"on": True}, 1.0)]
        )

    await rows.remove("home_1")

    assert list(await rows.load()) == ["homex1"]
    assert await stores.store("home_1").get("token") is None
    assert await stores.store("home_1").collection("notes", StoredNote).count() == 0
    assert await stores.store("homex1").get("token") == "t"
    assert await stores.store("homex1").collection("notes", StoredNote).count() == 1
    assert [s.entity_id for s in await LastStates(db).load()] == ["homex1.desk"]


async def test_client_rows_add_touch_revoke_and_load_the_paired_ones(db: Database) -> None:
    rows = ClientRows(db)
    await rows.add(StoredClient("tv", "TV", "guest", "h1", 2.0, None))
    await rows.add(StoredClient("phone", "Phone", "owner", "h2", 1.0, None))

    await rows.touch("tv", 7.0)
    revoked = await rows.revoke("phone", 8.0)
    again = await rows.revoke("phone", 9.0)
    unknown = await rows.revoke("nobody", 9.0)

    assert (revoked, again, unknown) == (True, False, False)
    assert await rows.load() == [StoredClient("tv", "TV", "guest", "h1", 2.0, 7.0)]


async def test_v2s_tables_cannot_come_back_by_a_downgrade(db: Database, tmp_path: Path) -> None:
    config = AlembicConfig()
    config.set_main_option("script_location", str(MIGRATIONS))
    config.set_main_option("sqlalchemy.url", f"sqlite:///{tmp_path / 'data' / 'shelter.db'}")

    with pytest.raises(NotImplementedError, match="only from a backup"):
        command.downgrade(config, "0006")


async def test_a_database_at_0008_opens_and_keeps_its_last_states(tmp_path: Path) -> None:
    path = tmp_path / "shelter.db"
    migrate_to(path, "0008")
    with closing(sqlite3.connect(path)) as connection:
        connection.execute(
            "INSERT INTO last_states VALUES"
            " ('tapo.plug', '{\"on\": true}', 9.0, '[\"tapo.plug\"]', 'Plug', 0, 8.0)"
        )
        connection.commit()

    db = await Database.open(path)
    try:
        assert await LastStates(db).load() == [
            StoredState("tapo.plug", "Plug", ("tapo.plug",), False, {"on": True}, 9.0)
        ]
    finally:
        await db.close()
