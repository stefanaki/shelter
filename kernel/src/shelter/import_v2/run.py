"""`shelter import-v2`: v2's plugin sections and tables into connections and their stores
(§10). It plans the whole import before it writes, and writes it in one transaction: a step
it cannot map leaves the database as it was."""

import asyncio
from collections import Counter
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass

from shelter_core import ConfigError, Plugin
from sqlalchemy import text, update
from sqlalchemy.ext.asyncio import AsyncSession

from shelter.admin_socket import hold_directory
from shelter.config import Paths
from shelter.db import ConnectionRows, Database, StoredConnection
from shelter.db.database import migrate
from shelter.db.tables import ConnectionKVRow, ConnectionRow, RecordRow
from shelter.import_v2.records import V2_TABLES, Record, copy_tables
from shelter.import_v2.sections import FromSections, Table, connections, read_sections
from shelter.import_v2.steps import Steps
from shelter.supervisor.rows import new_row

# The last revision that keeps v2's tables; the next one drops them.
WITH_V2_TABLES = "0006"


@dataclass(frozen=True, slots=True)
class Imported:
    connections: list[StoredConnection]
    # Records copied, by connection and collection.
    records: Mapping[tuple[str, str], int]
    # Steps and automations left out, and why.
    dropped: list[str]
    # v2's sections, which the person now removes from config.toml.
    sections: list[str]


async def import_v2(
    paths: Paths, plugins: Sequence[Plugin], clock: Callable[[], float]
) -> Imported:
    if not paths.database.exists():
        raise ConfigError(f"no database at {paths.database}")
    sections = read_sections(paths.config_file)
    with hold_directory(paths.data_dir):
        db = Database(paths.database)
        try:
            return await _import(db, paths, plugins, sections, clock)
        finally:
            await db.close()


async def _import(
    db: Database,
    paths: Paths,
    plugins: Sequence[Plugin],
    sections: Mapping[str, Table],
    clock: Callable[[], float],
) -> Imported:
    async with db.reading() as session:
        if not await _has_v2_tables(session):
            raise ConfigError(f"{paths.database} has no v2 tables: it was imported already")
    stored = await ConnectionRows(db, clock).load()
    added = _new_connections(plugins, connections(sections), stored)
    steps = Steps({row.id: row.plugin for row in [*stored.values(), *added]})
    async with db.reading() as session:
        copied = await copy_tables(session, steps)
    if copied.problems:
        raise ConfigError(
            "nothing was imported. Change these steps in v2 first:\n  "
            + "\n  ".join(copied.problems)
        )
    await asyncio.to_thread(migrate, paths.database, WITH_V2_TABLES)
    async with db.writing() as session:
        _add_connections(session, added, clock())
        # v2's go2rtc password was its `streams` connection's; v3's media connection runs go2rtc.
        await session.execute(
            update(ConnectionKVRow)
            .where(ConnectionKVRow.connection_id == "streams")
            .values(connection_id="media")
        )
        session.add_all(_record_row(record) for record in copied.records)
        for table in V2_TABLES:
            await session.execute(text(f"DELETE FROM {table}"))
    await asyncio.to_thread(migrate, paths.database)
    counts = Counter((record.connection, record.collection) for record in copied.records)
    return Imported(added, dict(counts), copied.dropped, sorted(sections))


async def _has_v2_tables(session: AsyncSession) -> bool:
    found = await session.scalars(
        text("SELECT name FROM sqlite_master WHERE type = 'table'"),
    )
    return set(V2_TABLES) <= set(found)


def _new_connections(
    plugins: Sequence[Plugin],
    wanted: Sequence[FromSections],
    stored: Mapping[str, StoredConnection],
) -> list[StoredConnection]:
    installed = {plugin.id: plugin for plugin in plugins}
    added: list[StoredConnection] = []
    for connection in wanted:
        plugin = installed.get(connection.plugin)
        if plugin is None:
            raise ConfigError(f"plugin {connection.plugin} is not installed")
        taken = [*stored, *(row.id for row in added)]
        added.append(
            new_row(
                plugin,
                connection.settings,
                taken,
                connection=connection.plugin,
                enabled=connection.enabled,
            )
        )
    return added


def _add_connections(session: AsyncSession, added: Sequence[StoredConnection], now: float) -> None:
    for row in added:
        session.add(
            ConnectionRow(
                id=row.id,
                plugin=row.plugin,
                enabled=row.enabled,
                settings=row.settings,
                guests=row.guests,
                created_at=now,
                updated_at=now,
            )
        )


def _record_row(record: Record) -> RecordRow:
    return RecordRow(
        connection_id=record.connection,
        collection=record.collection,
        id=record.id,
        group=record.group,
        at=record.at,
        value=record.value,
    )
